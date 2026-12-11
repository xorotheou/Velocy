import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker, Popup, CircleMarker, Polyline, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./styles.css";
import brandLogo from "./assets/velocy-v45-logo.png";
import { HomeIcon, PlanIcon, BusIcon, LiveMapIcon, SearchIcon, RoutesIcon, MapIcon, HeartIcon, SettingsIcon } from "./ui/icons";

/**
 * VeloCY V4.5 Explorer — mobile-first, vibrant UI (tabs: Home | Routes | Map | Favorites | Settings)
 * API base is relative (/api) for nginx/mobile webviews.
 */

const API_BASE = (import.meta.env.VITE_API_BASE || "/api").replace(/\/$/, "");

async function fetchJSON(url, opts) {
  const response = await fetch(url, opts);
  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json") ? await response.json() : await response.text();

  if (!response.ok) {
    const detail = typeof payload === "object" && payload !== null
      ? payload?.error?.message || payload?.detail || JSON.stringify(payload)
      : String(payload || `Request failed: ${response.status}`);
    throw new Error(detail);
  }

  return payload;
}

function safeHex(hexLike) {
  if (!hexLike) return null;
  const h = String(hexLike).replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return `#${h}`;
}

function hashColor(seed) {
  // deterministic pleasant-ish color from a string
  const s = String(seed ?? "");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const r = 80 + (h & 0x7f);
  const g = 80 + ((h >> 8) & 0x7f);
  const b = 80 + ((h >> 16) & 0x7f);
  return `rgb(${r}, ${g}, ${b})`;
}


function haversineMeters(aLat, aLon, bLat, bLon) {
  const toRad = (v) => (v * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLon - aLon);
  const aa =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(aa), Math.sqrt(1 - aa));
  return R * c;
}

function formatMeters(meters) {
  if (!Number.isFinite(meters)) return "—";
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function walkingMinutesFromMeters(meters) {
  if (!Number.isFinite(meters)) return null;
  return Math.max(1, Math.round(meters / 75));
}

function catchabilityLabel(walkMinutes, departureMinutes) {
  if (!Number.isFinite(walkMinutes) || !Number.isFinite(departureMinutes)) return { label: "Check timetable", tone: "neutral" };
  const margin = departureMinutes - walkMinutes;
  if (margin >= 3) return { label: "Likely catchable", tone: "good" };
  if (margin >= 0) return { label: "Tight", tone: "warn" };
  return { label: "Probably missed", tone: "bad" };
}

function formatPlannerDateTime(value) {
  if (!value) return "";
  try {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    return date.toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function toDatetimeLocalValue(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function isGeolocationSupported() {
  return typeof navigator !== "undefined" && "geolocation" in navigator;
}

function isSecureLocationContext() {
  if (typeof window === "undefined") return true;
  if (window.isSecureContext) return true;
  return ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
}

function locationPermissionLabel(permission) {
  if (permission === "granted") return "Allowed";
  if (permission === "denied") return "Blocked";
  if (permission === "prompt") return "Ask to use";
  return "Unknown";
}

function locationPermissionTone(permission) {
  if (permission === "granted") return "good";
  if (permission === "denied") return "bad";
  if (permission === "prompt") return "warn";
  return "neutral";
}

function locationHelpText(permission) {
  if (!isGeolocationSupported()) return "This device or browser does not expose location services.";
  if (!isSecureLocationContext()) return "Location requires HTTPS or localhost.";
  if (permission === "denied") return "Browser permission is blocked. Re-enable location access in site settings.";
  if (permission === "prompt") return "Tap a location button and the browser will ask for access.";
  if (permission === "granted") return "Location access is available.";
  return "Location access is available, but the browser has not reported its status yet.";
}

async function requestCurrentLocation(options = {}) {
  const {
    enableHighAccuracy = true,
    timeout = 9000,
    maximumAge = 15000,
  } = options;

  if (!isGeolocationSupported()) {
    throw new Error("Geolocation is not supported on this device.");
  }
  if (!isSecureLocationContext()) {
    throw new Error("Location requires HTTPS or localhost.");
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude });
      },
      (error) => {
        if (error?.code === 1) {
          reject(new Error("Location permission was denied. Enable location access in the browser, then try again."));
          return;
        }
        if (error?.code === 2) {
          reject(new Error("Location is unavailable right now. Try again when GPS or network location is ready."));
          return;
        }
        if (error?.code === 3) {
          reject(new Error("Location request timed out. Try again and keep the browser tab active."));
          return;
        }
        reject(new Error(error?.message || "Could not read your location."));
      },
      { enableHighAccuracy, timeout, maximumAge }
    );
  });
}

function normalizeStopPoint(stop) {
  if (!stop) return null;
  const lat = Number(stop.stop_lat ?? stop.lat);
  const lon = Number(stop.stop_lon ?? stop.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return {
    ...stop,
    lat,
    lon,
    stop_id: stop.stop_id || stop.id,
    stop_name: stop.stop_name || stop.name || stop.stop_id || stop.id || "Stop",
  };
}

function filterStopsByQuery(stops, query, selectedId) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) {
    return stops.filter((s) => s.stop_id !== selectedId).slice(0, 6);
  }
  const scored = [];
  for (const stop of stops) {
    if (stop.stop_id === selectedId) continue;
    const name = String(stop.stop_name || stop.name || "");
    const id = String(stop.stop_id || stop.id || "");
    const hay = `${name} ${id}`.toLowerCase();
    if (!hay.includes(q)) continue;
    let score = 0;
    if (name.toLowerCase().startsWith(q)) score += 5;
    if (id.toLowerCase().startsWith(q)) score += 4;
    if (name.toLowerCase().includes(q)) score += 2;
    score -= name.length / 500;
    scored.push({ score, stop });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 8).map((entry) => entry.stop);
}



function normalizeSearchText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9α-ωάέήίόύώϊϋΐΰ\s]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const knownPlaceDefinitions = [
  { label: "Limassol", type: "city", city: "limassol", lat: 34.7071, lon: 33.0226, aliases: ["limassol", "lemesos", "λεμεσος"] },
  { label: "Paphos / Pafos", type: "city", city: "paphos", lat: 34.7720, lon: 32.4297, aliases: ["paphos", "pafos", "παφος"] },
  { label: "Nicosia", type: "city", city: "nicosia", lat: 35.1856, lon: 33.3823, aliases: ["nicosia", "lefkosia", "λευκωσια"] },
  { label: "Larnaca", type: "city", city: "larnaca", lat: 34.9182, lon: 33.6201, aliases: ["larnaca", "larnaka", "λαρνακα"] },
  { label: "Famagusta", type: "city", city: "famagusta", lat: 35.1250, lon: 33.9500, aliases: ["famagusta", "ammochostos", "αμμοχωστος"] },
  { label: "Germasogeia", type: "area", city: "limassol", lat: 34.7182, lon: 33.0833, aliases: ["germasogia", "germasogeia", "yermasoyia", "γερμασογεια"] },
  { label: "Molos", type: "area", city: "limassol", lat: 34.6727, lon: 33.0447, aliases: ["molos", "limassol molos", "promenade", "παραλια μωλος"] },
  { label: "Limassol Marina", type: "area", city: "limassol", lat: 34.6688, lon: 33.0369, aliases: ["marina", "limassol marina", "μαρινα"] },
  { label: "Kanika", type: "area", city: "limassol", lat: 34.6908, lon: 33.0660, aliases: ["kanika", "kanika area", "κανικα"] },
  { label: "Kolossi", type: "village", city: "limassol", lat: 34.6689, lon: 32.9341, aliases: ["kolossi", "κολοσσι"] },
  { label: "Erimi", type: "village", city: "limassol", lat: 34.6807, lon: 32.9180, aliases: ["erimi", "εριμη"] },
  { label: "Tala", type: "village", city: "paphos", lat: 34.8375, lon: 32.4338, aliases: ["tala", "ταλα"] },
  { label: "Paphos Harbour", type: "area", city: "paphos", lat: 34.7566, lon: 32.4111, aliases: ["paphos harbour", "pafos harbour", "kato paphos", "κατω παφος"] },
];

function nearestStopToPoint(stops, lat, lon) {
  let best = null;
  let bestDistance = Infinity;
  for (const raw of stops || []) {
    const stop = normalizeStopPoint(raw);
    if (!stop) continue;
    const distance = haversineMeters(lat, lon, stop.lat, stop.lon);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = { ...stop, distance_m: distance };
    }
  }
  return best;
}

function buildLocationSuggestions(stops, query, selectedId) {
  const q = normalizeSearchText(query);
  const suggestions = [];
  for (const stop of filterStopsByQuery(stops, query, selectedId).slice(0, 7)) {
    suggestions.push({
      kind: "stop",
      id: `stop:${stop.stop_id || stop.id}`,
      label: stop.stop_name || stop.name || stop.stop_id || stop.id,
      subtitle: `Bus stop • ${stop.stop_id || stop.id}`,
      stop,
    });
  }
  if (q) {
    for (const place of knownPlaceDefinitions) {
      const aliases = [place.label, place.city, place.type, ...(place.aliases || [])].map(normalizeSearchText);
      const matched = aliases.some((alias) => alias && (alias.includes(q) || q.includes(alias)));
      if (!matched) continue;
      const nearest = nearestStopToPoint(stops, place.lat, place.lon);
      suggestions.push({
        kind: "place",
        id: `place:${place.label}:${nearest?.stop_id || "none"}`,
        label: place.label,
        subtitle: nearest
          ? `${place.type} • nearest stop ${nearest.stop_name} (${formatMeters(nearest.distance_m)})`
          : `${place.type} • switch to ${place.city} feed if no stop appears`,
        stop: nearest,
        place,
      });
    }
  }
  const seen = new Set();
  return suggestions.filter((item) => {
    if (!item.stop && item.kind !== "place") return false;
    const key = item.kind === "place" ? item.id : `stop:${item.stop?.stop_id || item.stop?.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 10);
}

function weatherCodeLabel(code) {
  const c = Number(code);
  if ([0].includes(c)) return "Sunny";
  if ([1, 2, 3].includes(c)) return "Cloudy";
  if ([45, 48].includes(c)) return "Fog";
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(c)) return "Rain";
  if ([95, 96, 99].includes(c)) return "Storm";
  return "Weather";
}

function estimateWalkStats(fromStop, toStop, walkingMinutes) {
  const a = normalizeStopPoint(fromStop);
  const b = normalizeStopPoint(toStop);
  if (!a || !b) {
    return { distanceMeters: null, walkingMinutes: walkingMinutes ?? 0, gradientLabel: "Needs route elevation data", uphillPercent: "—" };
  }
  const distanceMeters = haversineMeters(a.lat, a.lon, b.lat, b.lon);
  return {
    distanceMeters,
    walkingMinutes: walkingMinutes ?? walkingMinutesFromMeters(distanceMeters),
    gradientLabel: "DEM not connected yet",
    uphillPercent: "—",
  };
}

function normalizePolylinePoint(point) {
  if (!point) return null;
  const lat = Number(point.lat ?? point.stop_lat ?? point.shape_pt_lat);
  const lon = Number(point.lon ?? point.stop_lon ?? point.shape_pt_lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon };
}

function normalizePolylinePoints(points) {
  return (points || []).map(normalizePolylinePoint).filter(Boolean);
}

function buildPlannerPolyline(itinerary, routeShapes = {}, walkingPaths = [], originWalkPath = [], destinationWalkPath = []) {
  const busLines = [];
  const walkLines = [];
  const points = [];
  const legs = itinerary?.legs || [];
  const originPath = normalizePolylinePoints(originWalkPath);
  if (originPath.length > 1) {
    walkLines.push(originPath.map((point) => [point.lat, point.lon]));
    points.push(...originPath);
  }
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    const shapePoints = normalizePolylinePoints(routeShapes?.[leg.route_id]);
    const from = normalizeStopPoint(leg.from_stop);
    const to = normalizeStopPoint(leg.to_stop);
    const busPositions = shapePoints.length > 1 ? shapePoints.map((point) => [point.lat, point.lon]) : (from && to ? [[from.lat, from.lon], [to.lat, to.lon]] : []);
    if (busPositions.length > 1) {
      busLines.push(busPositions);
      points.push(...busPositions.map(([lat, lon]) => ({ lat, lon })));
    } else if (from && to) {
      busLines.push([[from.lat, from.lon], [to.lat, to.lon]]);
      points.push(from, to);
    }
    if (i < legs.length - 1) {
      const walkGeometry = normalizePolylinePoints(walkingPaths?.[i]);
      const walkFrom = normalizeStopPoint(leg.to_stop);
      const walkTo = normalizeStopPoint(legs[i + 1].from_stop);
      if (walkGeometry.length > 1) {
        walkLines.push(walkGeometry.map((point) => [point.lat, point.lon]));
        points.push(...walkGeometry);
      } else if (walkFrom && walkTo && walkFrom.stop_id !== walkTo.stop_id) {
        walkLines.push([[walkFrom.lat, walkFrom.lon], [walkTo.lat, walkTo.lon]]);
        points.push(walkFrom, walkTo);
      }
    }
  }
  const destinationPath = normalizePolylinePoints(destinationWalkPath);
  if (destinationPath.length > 1) {
    walkLines.push(destinationPath.map((point) => [point.lat, point.lon]));
    points.push(...destinationPath);
  }
  return { busLines, walkLines, points };
}

async function shareTextPayload({ title, text }) {
  const payload = { title: title || "VeloCY route", text };
  if (navigator.share) {
    try {
      await navigator.share(payload);
      return "Shared";
    } catch (error) {
      if (error?.name === "AbortError") return "Share cancelled";
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return "Copied route details. Paste them into WhatsApp, Viber, SMS, or email.";
  } catch {
    const mailto = `mailto:?subject=${encodeURIComponent(payload.title)}&body=${encodeURIComponent(text)}`;
    window.location.href = mailto;
    return "Opened email share fallback.";
  }
}

function routeShareText(route, city) {
  const label = routePublicLabel(route) || route?.route_id || "bus";
  const name = routeReadableName(route);
  return `VeloCY route ${name} (${city})\nOpen the VeloCY live map, choose route ${label}, and follow the bus. If you do not have the app, use this route number and city as the reference.`;
}

function planShareText(plan) {
  const first = plan?.legs?.[0];
  const last = plan?.legs?.[plan?.legs?.length - 1];
  if (!first || !last) return "VeloCY trip plan is not ready yet.";
  const lines = [
    `VeloCY trip: ${first.from_stop?.name || first.from_stop?.id} → ${last.to_stop?.name || last.to_stop?.id}`,
    `Departure: ${formatPlannerDateTime(first.departure_time) || "check app"}`,
    `Arrival: ${formatPlannerDateTime(last.arrival_time) || "check app"}`,
    `Total: ${plan.total_travel_minutes || "—"} min`,
    "Steps:",
  ];
  for (const leg of plan.legs || []) {
    lines.push(`• ${readableLegRouteName(leg)}: ${leg.from_stop?.name || leg.from_stop?.id} → ${leg.to_stop?.name || leg.to_stop?.id}`);
  }
  return lines.join("\n");
}



function parseDateMaybe(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function minutesUntil(value, now = new Date()) {
  const date = parseDateMaybe(value);
  if (!date) return null;
  return Math.round((date.getTime() - now.getTime()) / 60000);
}

function stopDisplayName(stop) {
  return stop?.stop_name || stop?.name || stop?.id || stop?.stop_id || "Stop";
}

function stopIdValue(stop) {
  return stop?.stop_id || stop?.id || "";
}

function stopPointFromLegStop(stop) {
  if (!stop) return null;
  const lat = Number(stop.lat ?? stop.stop_lat);
  const lon = Number(stop.lon ?? stop.stop_lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return {
    stop_id: stop.id || stop.stop_id,
    stop_name: stop.name || stop.stop_name || stop.id || stop.stop_id || "Stop",
    lat,
    lon,
  };
}

function firstItineraryFromPlan(plan) {
  if (Array.isArray(plan?.alternatives) && plan.alternatives.length) return plan.alternatives[0];
  if (Array.isArray(plan?.legs) && plan.legs.length) return { ...plan, legs: plan.legs };
  return null;
}

function calculateRouteConfidence(itinerary, vehicles = []) {
  if (!itinerary?.legs?.length) return { label: "Not ready", tone: "neutral", reasons: ["No itinerary has been calculated yet."] };
  const reasons = [];
  let score = 82;
  const transferCount = itinerary.transfer_count ?? Math.max(0, itinerary.legs.length - 1);
  const walkingMinutes = Number(itinerary.walking_minutes ?? 0);
  if (transferCount >= 2) { score -= 18; reasons.push("Multiple changes increase missed-connection risk."); }
  else if (transferCount === 1) { score -= 8; reasons.push("One transfer needs attention."); }
  else reasons.push("No transfer required.");
  if (walkingMinutes > 18) { score -= 14; reasons.push("Walking time is long, so leave extra margin."); }
  else if (walkingMinutes > 8) { score -= 6; reasons.push("Moderate walking section included."); }
  else reasons.push("Walking section is short.");
  const firstRoute = String(itinerary.legs[0]?.route_name || itinerary.legs[0]?.route_id || "");
  const liveMatch = (vehicles || []).some((vehicle) => String(vehicleRouteLabel(vehicle)) === firstRoute || String(vehicle?.route_id || "") === firstRoute);
  if (liveMatch) reasons.push("A live vehicle is visible for the first bus line.");
  else { score -= 16; reasons.push("No live vehicle is currently visible for the first leg; schedule/prediction may be used."); }
  const mins = minutesUntil(itinerary.legs[0]?.departure_time);
  if (Number.isFinite(mins) && mins < 0) { score -= 35; reasons.push("The first departure time appears to be in the past."); }
  else if (Number.isFinite(mins) && mins <= Math.max(5, walkingMinutes + 2)) { score -= 18; reasons.push("Departure margin looks tight."); }
  if (score >= 74) return { label: "High confidence", tone: "good", reasons };
  if (score >= 48) return { label: "Medium confidence", tone: "warn", reasons };
  return { label: "Low confidence", tone: "bad", reasons };
}

function detectMissedBusRisk(itinerary, walkingSpeedMpm = 75) {
  const firstLeg = itinerary?.legs?.[0];
  if (!firstLeg) return null;
  const mins = minutesUntil(firstLeg.departure_time);
  if (!Number.isFinite(mins)) return null;
  const walkingMinutes = Number(itinerary.walking_minutes ?? 0);
  const minimumMargin = Math.max(3, Math.round(walkingMinutes * 0.35));
  if (mins < 0) return { status: "missed", message: "This first bus departure appears to have already passed.", marginMinutes: mins };
  if (mins <= minimumMargin) return { status: "tight", message: `This first bus leaves in about ${mins} min. That is tight once walking and crossing time are included.`, marginMinutes: mins };
  return null;
}

function buildRouteExplanation(itinerary, preference, confidence) {
  if (!itinerary?.legs?.length) return ["No route has been selected yet."];
  const transferCount = itinerary.transfer_count ?? Math.max(0, itinerary.legs.length - 1);
  const walkingMinutes = itinerary.walking_minutes ?? 0;
  const totalMinutes = itinerary.total_travel_minutes ?? "—";
  const prefText = {
    fastest: "fastest total journey time",
    fewest_transfers: "least changes",
    least_walking: "least walking",
    one_bus: "one-bus preference",
    multiple_buses: "multiple-bus route search",
  }[preference] || "current preference";
  const lines = [
    `Chosen because it best matches your ${prefText} setting among the returned options.`,
    `Total travel time is about ${totalMinutes} min, with ${transferCount} change${transferCount === 1 ? "" : "s"}.`,
    `Walking estimate is ${walkingMinutes} min before elevation data is connected.`,
  ];
  if (itinerary.walking_distance_m) lines.push(`Shortest walking section is about ${formatMeters(itinerary.walking_distance_m)}.`);
  if (confidence?.label) lines.push(`${confidence.label}: ${confidence.reasons?.[0] || "confidence calculated from live data, walking, and transfers."}`);
  if (itinerary.legs.length === 1) lines.push("It uses one bus, so it reduces transfer confusion and second-ticket risk.");
  else lines.push("The app will mark each bus section separately and draw walking links in red.");
  return lines;
}

function buildFollowShareText({ route, plan, stop, vehicle, city }) {
  const itinerary = firstItineraryFromPlan(plan);
  const lines = ["VeloCY follow card", `City: ${city || route?.city || "Cyprus"}`];
  if (route) lines.push(`Route: ${routeReadableName(route)}`.trim());
  if (stop) lines.push(`Stop: ${stopDisplayName(stop)} (${stopIdValue(stop) || "no stop id"})`);
  if (vehicle) lines.push(`Bus: route ${vehicle.routeLabel || vehicleRouteLabel(vehicle)} ${vehicle.predicted ? "(estimated, not live)" : "(live/last reported)"}`);
  if (itinerary?.legs?.length) {
    const first = itinerary.legs[0];
    const last = itinerary.legs[itinerary.legs.length - 1];
    lines.push(`Trip: ${first.from_stop?.name || first.from_stop?.id || "Origin"} → ${last.to_stop?.name || last.to_stop?.id || "Destination"}`);
    lines.push(`Depart: ${formatPlannerDateTime(first.departure_time) || "check app"}`);
    lines.push(`Arrive: ${formatPlannerDateTime(last.arrival_time) || "check app"}`);
    lines.push(`Total: ${itinerary.total_travel_minutes || plan?.total_travel_minutes || "—"} min`);
    lines.push("Steps:");
    for (const leg of itinerary.legs) lines.push(`• ${readableLegRouteName(leg)}: ${leg.from_stop?.name || leg.from_stop?.id} → ${leg.to_stop?.name || leg.to_stop?.id}`);
  }
  lines.push("This is a lightweight share card. Live GPS may change; always check the displayed app warning if positions are estimated.");
  return lines.filter(Boolean).join("\n");
}


function journeyTrafficPoints(itinerary) {
  const first = itinerary?.legs?.[0];
  const last = itinerary?.legs?.[itinerary?.legs?.length - 1];
  const origin = stopPointFromLegStop(first?.from_stop) || normalizeStopPoint(first?.from_stop);
  const destination = stopPointFromLegStop(last?.to_stop) || normalizeStopPoint(last?.to_stop);
  if (!origin || !destination) return null;
  const waypoints = [];
  for (const leg of itinerary?.legs || []) {
    const a = stopPointFromLegStop(leg.from_stop) || normalizeStopPoint(leg.from_stop);
    const b = stopPointFromLegStop(leg.to_stop) || normalizeStopPoint(leg.to_stop);
    if (a) waypoints.push({ lat: a.lat, lon: a.lon });
    if (b) waypoints.push({ lat: b.lat, lon: b.lon });
  }
  return { origin, destination, waypoints: waypoints.slice(1, -1).slice(0, 8) };
}

function JourneyConfidenceStrip({ confidence }) {
  if (!confidence) return null;
  const firstReason = confidence.reasons?.[0] || "Confidence is calculated from live data, walking time, route complexity, and departure margin.";
  return (
    <div className={`journeyConfidenceStrip journeyConfidenceStrip--${confidence.tone || "neutral"}`}>
      <strong>{confidence.label || "Confidence"}</strong>
      <span>{firstReason}</span>
    </div>
  );
}

function TrafficAdvisoryPanel({ advice, loading }) {
  if (loading) {
    return <div className="trafficAdvisory trafficAdvisory--loading"><strong>Checking traffic conditions…</strong><span>Looking for major road congestion along the planned corridor.</span></div>;
  }
  if (!advice) return null;
  const tone = advice.severity || "neutral";
  return (
    <div className={`trafficAdvisory trafficAdvisory--${tone}`}>
      <strong>{advice.title || "Traffic advisory"}</strong>
      <span>{advice.message || "No traffic message available."}</span>
      {advice.source ? <em>Source: {advice.source}</em> : null}
    </div>
  );
}

function DisruptionBanner({ confidence, vehicles = [], predictionMode = false, trafficAdvice }) {
  const warnings = [];
  if (predictionMode) warnings.push("This route is in estimated mode because no live GPS point is available.");
  if (trafficAdvice?.severity === "high") warnings.push(trafficAdvice.message || "Major traffic may delay this route.");
  if (confidence?.tone === "bad") warnings.push(confidence.reasons?.[0] || "This journey has low confidence right now.");
  const stale = (vehicles || []).filter((v) => vehicleFreshnessTone(vehicleAgeSeconds(v)) === "stale").length;
  if (stale) warnings.push(`${stale} live vehicle update${stale === 1 ? " is" : "s are"} stale; timings may move.`);
  if (!warnings.length) return null;
  return <div className="userImpactWarning">⚠️ {warnings[0]}</div>;
}

function BoardingConfirmationCard({ departure, routeName }) {
  const label = departure?.route_short_name || departure?.route_name || departure?.route_id || routeName || "Bus";
  const direction = departure?.trip_headsign || departure?.route_name || "check the destination sign";
  return (
    <div className="boardingConfirmCard">
      <div className="boardingConfirmEyebrow">BOARDING CONFIRMATION</div>
      <div className="boardingConfirmMain">Board only if the sign says</div>
      <div className="boardingConfirmRoute"><span>{label}</span><strong>{direction}</strong></div>
      <div className="boardingConfirmWarning">Do not board the same number in the opposite direction.</div>
    </div>
  );
}

function StopByStopMiniTimeline({ stops = [], title = "Stop timeline", limit = 9 }) {
  const items = (stops || []).map((s, idx) => ({
    id: s.stop_id || s.id || `stop-${idx}`,
    name: s.stop_name || s.name || s.stop_id || s.id || `Stop ${idx + 1}`,
    sequence: Number(s.stop_sequence || idx + 1),
    time: formatGtfsClock(s.departure_time || s.arrival_time),
  })).filter((s) => s.name);
  if (!items.length) return null;
  const head = items.slice(0, limit);
  const hidden = Math.max(0, items.length - head.length);
  return (
    <div className="miniStopTimeline">
      <div className="miniStopTimelineHeader"><strong>{title}</strong><span>{items.length} stops</span></div>
      <ol>
        {head.map((s, idx) => <li key={`${s.id}:${idx}`}><span>{s.sequence}</span><strong>{s.name}</strong><em>{s.time}</em></li>)}
      </ol>
      {hidden ? <div className="muted miniTimelineMore">+ {hidden} more stops. Open full route detail for the complete timeline.</div> : null}
    </div>
  );
}

function JourneyCompanionScreen({ plan, vehicles = [], walkingSpeedMpm, nearestBoard = [], onBack, onOpenMap, onPanic, onShareFollow }) {
  const itinerary = firstItineraryFromPlan(plan);
  const confidence = calculateRouteConfidence(itinerary, vehicles);
  const firstLeg = itinerary?.legs?.[0];
  const lastLeg = itinerary?.legs?.[itinerary?.legs?.length - 1];
  const minsToDepart = minutesUntil(firstLeg?.departure_time);
  const walkingMinutes = Number(itinerary?.walking_minutes ?? 0);
  const stage = !itinerary?.legs?.length
    ? "Plan a trip first"
    : Number.isFinite(minsToDepart) && minsToDepart > Math.max(4, walkingMinutes)
      ? "Walk to the stop"
      : Number.isFinite(minsToDepart) && minsToDepart >= -1
        ? "Wait and board"
        : "Recover / next option";
  const stageCards = [
    ["1", "Walk", firstLeg?.from_stop?.name || firstLeg?.from_stop?.id || "origin stop"],
    ["2", "Wait", formatPlannerDateTime(firstLeg?.departure_time) || "next departure"],
    ["3", "Board", readableLegRouteName(firstLeg || {})],
    ["4", "Ride", lastLeg?.to_stop?.name || lastLeg?.to_stop?.id || "destination stop"],
    ["5", "Arrive", formatPlannerDateTime(lastLeg?.arrival_time) || "arrival"],
  ];

  return (
    <div className="journeyShell shell">
      <AppBar title="Journey Companion" left={<IconButton onClick={onBack} title="Back">←</IconButton>} right={null} />
      {!itinerary?.legs?.length ? (
        <Card className="journeyCompanionHero"><div className="heroTitle">No active journey yet</div><div className="muted">Plan a trip, then press Start Journey.</div></Card>
      ) : (
        <>
          <section className="journeyCompanionHero card">
            <div className="sectionEyebrow">LIVE JOURNEY MODE</div>
            <div className="heroTitle">{stage}</div>
            <div className="heroSubtitle">{firstLeg?.from_stop?.name || firstLeg?.from_stop?.id} → {lastLeg?.to_stop?.name || lastLeg?.to_stop?.id}</div>
            <JourneyConfidenceStrip confidence={confidence} />
          </section>
          <div className="journeyStageGrid">
            {stageCards.map(([n, title, detail]) => <div className="journeyStageCard" key={n}><span>{n}</span><strong>{title}</strong><em>{detail || "—"}</em></div>)}
          </div>
          <Card className="journeyPrimaryInstruction">
            <strong>{stage === "Recover / next option" ? "The first departure may have passed." : stage}</strong>
            <p>{stage === "Walk to the stop" ? `Leave now if you need about ${walkingMinutes || "a few"} min walking buffer.` : stage === "Wait and board" ? "Stay on this screen. Check the bus number and destination sign before boarding." : "Use recovery or re-plan from your current position."}</p>
            <div className="plannerStepActions">
              <button className="chip" type="button" onClick={onOpenMap}>Open map</button>
              <button className="chip panicChip" type="button" onClick={onPanic}>Don’t let me miss it</button>
              <button className="chip" type="button" onClick={() => onShareFollow?.({ plan })}>Share follow</button>
            </div>
          </Card>
          <div className="plannerTimelinePhase2">
            {(itinerary.legs || []).map((leg, idx) => <div key={idx} className="timelineLeg"><div className="timelineRail"><span>{idx + 1}</span></div><div className="plannerStepCard timelineStepCard"><div className="h3">{readableLegRouteName(leg)}</div><div className="plannerStepRoute"><div className="plannerStepPlace"><div className="plannerStepPlace__label">Board</div><div className="plannerStepPlace__name">{leg.from_stop?.name || leg.from_stop?.id}</div></div><div className="plannerStepArrow">→</div><div className="plannerStepPlace"><div className="plannerStepPlace__label">Get off</div><div className="plannerStepPlace__name">{leg.to_stop?.name || leg.to_stop?.id}</div></div></div></div></div>)}
          </div>
        </>
      )}
    </div>
  );
}

function wrongSideWarningForStop({ userLocation, selectedStop, allStops }) {
  const selected = normalizeStopPoint(selectedStop);
  if (!userLocation || !selected) return null;
  const nearest = nearestStopToPoint(allStops, userLocation.lat, userLocation.lon);
  if (!nearest || nearest.stop_id === selected.stop_id) return null;
  const selectedDistance = haversineMeters(userLocation.lat, userLocation.lon, selected.lat, selected.lon);
  if (nearest.distance_m < 130 && selectedDistance > nearest.distance_m + 25) {
    const sameRoadHint = normalizeSearchText(nearest.stop_name).slice(0, 10) === normalizeSearchText(selected.stop_name).slice(0, 10);
    return {
      nearest,
      selectedDistance,
      message: sameRoadHint
        ? `You may be at the opposite-direction stop. The selected stop is ${formatMeters(selectedDistance)} away; nearest detected stop is ${formatMeters(nearest.distance_m)} away.`
        : `You may not be at the selected stop. Nearest detected stop is ${nearest.stop_name} (${formatMeters(nearest.distance_m)} away).`,
    };
  }
  return null;
}

function createBusIcon({ label, dotColor, active }) {
  const safeLabel = String(label ?? "BUS").slice(0, 5);
  const safeColor = dotColor || "var(--primary)";
  const cls = ["busMarker", "busMarkerRing", active ? "busMarkerActive" : ""].filter(Boolean).join(" ");
  const html = `
    <div class="${cls}">
      <span class="busDot" style="background:${safeColor}"></span>
      <span>${safeLabel}</span>
    </div>
  `;
  return L.divIcon({
    className: "busDivIcon",
    html,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -18],
  });
}


function vehicleIdentity(v, fallback = "vehicle") {
  return String(v?.vehicle_id ?? v?.id ?? v?.vehicleId ?? fallback);
}

function vehicleRouteLabel(v) {
  return String(v?.route_label ?? v?.route_short_name ?? v?.route ?? v?.route_id ?? v?.routeId ?? "BUS");
}

function vehicleHeadSign(v) {
  return String(v?.trip_headsign ?? v?.headsign ?? v?.destination ?? "Direction not available");
}

function vehicleUpdatedDate(v) {
  const raw = v?.updated_at ?? v?.updatedAt ?? v?.timestamp;
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isFinite(date.getTime()) ? date : null;
}

function vehicleAgeSeconds(v, now = Date.now()) {
  const date = vehicleUpdatedDate(v);
  if (!date) return null;
  return Math.max(0, Math.round((now - date.getTime()) / 1000));
}

function formatVehicleAge(seconds) {
  if (!Number.isFinite(seconds)) return "unknown age";
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  return `${hours}h ago`;
}

function vehicleFreshnessTone(seconds) {
  if (!Number.isFinite(seconds)) return "unknown";
  if (seconds <= 60) return "fresh";
  if (seconds <= 180) return "recent";
  return "stale";
}

function formatLastRefresh(value) {
  if (!value) return "not refreshed yet";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "not refreshed yet";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

const REPORT_STORAGE_KEY = "velocy45:reports";
const LAST_ROUTE_STORAGE_KEY = "velocy45:last-route";
const TRIP_PRESETS_STORAGE_KEY = "velocy45:trip-presets";
const LIVE_ROUTE_FILTER_DEFAULT = "__default_live_routes__";
const LIVE_ROUTE_FILTER_NONE = "__none__";

const poiLayerDefinitions = [
  { key: "kiosks", label: "Kiosks", icon: "▣", color: "#F97316" },
  { key: "pharmacies", label: "Pharmacies", icon: "+", color: "#16A34A" },
  { key: "supermarkets", label: "Supermarkets", icon: "S", color: "#7C3AED" },
  { key: "banks", label: "Banks", icon: "€", color: "#0F766E" },
  { key: "bicycles", label: "Bicycles", icon: "↺", color: "#2563EB" },
  { key: "scooters", label: "Scooters", icon: "↯", color: "#0891B2" },
  { key: "police", label: "Police", icon: "P", color: "#1E3A8A" },
  { key: "hospitals", label: "Hospitals", icon: "H", color: "#DC2626" },
];

const stopLayerDefinitions = [
  { key: "localStops", label: "Local bus stops", color: "#1E56DB" },
  { key: "intercityStops", label: "Intercity stops", color: "#7C3AED" },
  { key: "airportStops", label: "Airport express stops", color: "#F59E0B" },
];

function routePublicLabel(route) {
  return String(route?.route_short_name || route?.route_label || route?.route_id || "").trim();
}

function routeLabelKey(route) {
  return `${String(route?.city || "").trim().toLowerCase()}:${routePublicLabel(route)}`;
}

function routeLongName(route) {
  return String(route?.route_long_name || route?.route_desc || route?.name || "").trim();
}

function routeDisplayLabel(route, cities = [], ambiguousCount = 1) {
  const base = routeReadableName(route);
  const city = route?.city ? cityLabelForId(route.city, cities) : "";
  if (city && ambiguousCount > 1) return `${base} • ${city}`;
  return city && !base.includes(city) ? `${base} • ${city}` : base;
}

function readableLegRouteName(leg) {
  const label = String(leg?.route_name || leg?.route_short_name || leg?.route_id || "Bus").trim();
  const headsign = String(leg?.trip_headsign || leg?.headsign || leg?.route_long_name || "").trim();
  return headsign && headsign !== label ? `${label} — ${headsign}` : label;
}

function routeReadableName(route, fallback = "Route") {
  if (!route) return fallback;
  const custom = String(route.nickname || "").trim();
  const short = routePublicLabel(route) || String(route.route_id || "").trim();
  const stored = String(route.route_readable_name || "").trim();
  const variant = deriveRouteVariantLabel(route);
  const name = stored || variant || routeLongName(route) || route.route_id || fallback;
  if (custom) {
    const cleanName = String(name || "").trim();
    const official = short && (cleanName.startsWith(`${short} —`) || cleanName.startsWith(`Route ${short}`)) ? cleanName : (short ? `${short} — ${cleanName || route.route_id || fallback}` : cleanName);
    return `${custom} • ${official}`;
  }
  if (!short) return name || fallback;
  const cleanName = String(name || "").trim();
  if (!cleanName || cleanName === short || cleanName === route.route_id) return `Route ${short}`;
  if (cleanName.startsWith(`${short} —`) || cleanName.startsWith(`Route ${short}`)) return cleanName;
  return `${short} — ${cleanName}`;
}

function routeGroupReadableName(group) {
  const primary = group?.variants?.[0];
  const short = group?.lineId || routePublicLabel(primary);
  const summary = summarizeVariantSet(group?.variants || []);
  if (!summary || summary === "No variant details") return `Route ${short}`;
  return `${short} — ${summary}`;
}

function uniqueRouteLabels(labels) {
  return Array.from(new Set((labels || []).map((x) => String(x || "").trim()).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
}

function loadLastRoute() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LAST_ROUTE_STORAGE_KEY) || "null");
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function defaultLiveLabelsForCity(city, favorites, lastRoute) {
  const labels = [];
  if (lastRoute?.city === city) labels.push(lastRoute.label || lastRoute.route_short_name || lastRoute.route_id);
  for (const favorite of favorites || []) {
    if (favorite.city === city) labels.push(favorite.route_short_name || favorite.route_id);
  }
  return uniqueRouteLabels(labels);
}

function routeMatchesAirportExpress(route) {
  const hay = `${routePublicLabel(route)} ${routeLongName(route)} ${route?.route_id || ""}`.toLowerCase();
  return hay.includes("airport") || hay.includes("αεροδ") || hay.includes("express");
}

function currentTransitStopLayer(city, routes) {
  if (city === "national") return "intercityStops";
  if ((routes || []).some(routeMatchesAirportExpress)) return "airportStops";
  return "localStops";
}

function createPoiIcon(layerKey) {
  const def = poiLayerDefinitions.find((layer) => layer.key === layerKey) || poiLayerDefinitions[0];
  const html = `<div class="poiMarker" style="--poi-color:${def.color}"><span>${def.icon}</span></div>`;
  return L.divIcon({
    className: "poiDivIcon",
    html,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -14],
  });
}


const reportIssueTypes = [
  { value: "delay", label: "Delay", hint: "Bus late, early, or missing real-time timing." },
  { value: "no_show", label: "No show", hint: "Scheduled service did not arrive." },
  { value: "crowding", label: "Crowding", hint: "Vehicle was too full or hard to board." },
  { value: "accessibility", label: "Accessibility", hint: "Ramp, walking, stop access, or mobility issue." },
  { value: "map_data", label: "Map/data", hint: "Wrong stop, route, vehicle, or timetable data." },
  { value: "safety", label: "Safety", hint: "Unsafe stop, vehicle, or passenger situation." },
  { value: "other", label: "Other", hint: "Anything else that needs review." },
];

const reportPriorities = [
  { value: "low", label: "Low" },
  { value: "normal", label: "Normal" },
  { value: "high", label: "High" },
];

function loadStoredReports() {
  try {
    const primary = JSON.parse(localStorage.getItem(REPORT_STORAGE_KEY) || "[]");
    return Array.isArray(primary) ? primary : [];
  } catch {
    return [];
  }
}

function loadStoredTripPresets() {
  try {
    const primary = JSON.parse(localStorage.getItem(TRIP_PRESETS_STORAGE_KEY) || "[]");
    return Array.isArray(primary) ? primary : [];
  } catch {
    return [];
  }
}

function normalizeTripPreset(preset, index = 0) {
  if (!preset || typeof preset !== "object") return null;
  const id = String(preset.id || `${preset.name || "trip"}:${index}`).trim();
  const name = String(preset.name || preset.label || `Trip ${index + 1}`).trim();
  if (!id || !name) return null;
  return {
    id,
    name,
    city: String(preset.city || "").trim(),
    fromStop: String(preset.fromStop || preset.from_stop || preset.fromStopId || preset.from_stop_id || "").trim(),
    toStop: String(preset.toStop || preset.to_stop || preset.toStopId || preset.to_stop_id || "").trim(),
    fromQuery: String(preset.fromQuery || preset.from_query || preset.fromLabel || preset.originLabel || preset.origin || "").trim(),
    toQuery: String(preset.toQuery || preset.to_query || preset.toLabel || preset.destinationLabel || preset.destination || "").trim(),
    updatedAt: preset.updatedAt || preset.updated_at || null,
  };
}

function formatPresetRoute(preset) {
  const from = preset?.fromQuery || preset?.fromStop || "Origin";
  const to = preset?.toQuery || preset?.toStop || "Destination";
  return `${from} → ${to}`;
}

function reportTypeLabel(value) {
  return reportIssueTypes.find((type) => type.value === value)?.label || "Report";
}

function formatReportDate(value) {
  if (!value) return "just now";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "just now";
  return date.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function TripPresetRail({ presets = [], onUsePreset, onSaveCurrent, onDeletePreset, canSaveCurrent = false, emptyHint = "Save trips like Home → Work or School → Home." }) {
  const visiblePresets = (presets || []).slice(0, 4);
  return (
    <section className="tripPresetRail card" aria-label="Trip presets">
      <div className="tripPresetRail__header">
        <div>
          <div className="sectionEyebrow">TRIP PRESETS</div>
          <div className="h3">Pinned trips</div>
        </div>
        {canSaveCurrent ? (
          <button className="chip tripPresetRail__save" type="button" onClick={onSaveCurrent}>Save current trip</button>
        ) : null}
      </div>
      {visiblePresets.length ? (
        <div className="tripPresetRail__grid">
          {visiblePresets.map((preset) => (
            <article key={preset.id} className="tripPresetCard">
              <button type="button" className="tripPresetCard__main" onClick={() => onUsePreset?.(preset)}>
                <strong>{preset.name}</strong>
                <span>{formatPresetRoute(preset)}</span>
              </button>
              {onDeletePreset ? (
                <button type="button" className="tripPresetCard__delete" onClick={() => onDeletePreset?.(preset)} aria-label={`Remove preset ${preset.name}`}>×</button>
              ) : null}
            </article>
          ))}
        </div>
      ) : (
        <div className="muted tripPresetRail__empty">{emptyHint}</div>
      )}
    </section>
  );
}

function HomeHeroCard({ tripPresetCount = 0, onStartPlanner, onOpenMap, onUseLocation }) {
  return (
    <section className="homeHeroCard card">
      <div className="homeHeroCard__copy">
        <div className="sectionEyebrow">NEXT TRIP</div>
        <div className="heroTitle">Plan, pin, and board faster.</div>
        <div className="heroSubtitle">Use saved trips first, then jump straight into the planner or live map.</div>
      </div>
      <div className="homeHeroCard__actions">
        <button className="homeHeroCard__primary" type="button" onClick={onStartPlanner}>Start Journey</button>
        <div className="homeHeroCard__secondaryRow">
          <button className="chip" type="button" onClick={onOpenMap}>Live map</button>
          <button className="chip" type="button" onClick={onUseLocation}>Use location</button>
        </div>
        <div className="homeHeroCard__meta">
          <span>{tripPresetCount} saved preset{tripPresetCount === 1 ? "" : "s"}</span>
          <span>Fastest route first</span>
        </div>
      </div>
    </section>
  );
}

function LocationAccessCard({ permission = "unknown", onRequestLocation, onChooseLocation, currentLocation = null, error = "" }) {
  const actionLabel = currentLocation ? "Refresh location" : "Allow location";
  const canChooseLocation = !currentLocation || permission === "denied" || permission === "prompt" || permission === "unknown";
  return (
    <section className="locationAccessCard card">
      <div className="locationAccessCard__copy">
        <div className="sectionEyebrow">LOCATION ACCESS</div>
        <div className="h3">Let the app use your position</div>
        <div className="muted">
          {currentLocation
            ? "Location is active. The app can rank nearby stops, recenter the map, and fill origin fields from where you are now."
            : `${locationHelpText(permission)} ${canChooseLocation ? "If GPS is unavailable, choose a location on the map instead." : ""}`.trim()}
        </div>
      </div>
      <div className="locationAccessCard__actions">
        <span className={`locationAccessCard__status locationAccessCard__status--${locationPermissionTone(permission)}`}>
          {locationPermissionLabel(permission)}
        </span>
        <div className="locationAccessCard__buttonRow">
          <button className="chip" type="button" onClick={onRequestLocation}>{actionLabel}</button>
          {canChooseLocation ? <button className="chip" type="button" onClick={onChooseLocation}>Choose location</button> : null}
        </div>
      </div>
      {error ? <div className="err locationAccessCard__error">{error}</div> : null}
    </section>
  );
}


function RecenterMap({ target, zoom = 16 }) {
  const map = useMap();

  useEffect(() => {
    if (!target || !Number.isFinite(target.lat) || !Number.isFinite(target.lon)) return;
    map.flyTo([target.lat, target.lon], zoom, { duration: 0.8 });
  }, [map, target, zoom]);

  return null;
}

function OpenStopPopup({ target, markerRef }) {
  useEffect(() => {
    if (!target || !markerRef?.current) return;
    const marker = markerRef.current;
    const open = () => {
      try {
        marker.openPopup();
      } catch {}
    };
    open();
    const id = window.setTimeout(open, 900);
    return () => window.clearTimeout(id);
  }, [target, markerRef]);

  return null;
}

function MapStopPopupContent({
  stop,
  departures = [],
  loading = false,
  error = "",
  routeChipList = [],
  onSelectRoute,
}) {
  if (!stop) return null;

  const walkMinutes = walkingMinutesFromMeters(stop.distance_m);
  const normalizedDepartures = useMemo(() => {
    return (departures || [])
      .map((dep, idx) => {
        const minutes = Number.isFinite(Number(dep?.minutes)) ? Number(dep.minutes) : minutesUntil(dep?.departure_time);
        return { ...dep, idx, minutes };
      })
      .sort((a, b) => {
        const aMinutes = Number.isFinite(a.minutes) ? a.minutes : 9999;
        const bMinutes = Number.isFinite(b.minutes) ? b.minutes : 9999;
        return aMinutes - bMinutes;
      });
  }, [departures]);

  const routeSummaries = useMemo(() => {
    const byRoute = new Map();
    for (const dep of normalizedDepartures) {
      const routeKey = String(dep.route_id || dep.route_short_name || dep.route_name || dep.trip_id || `dep-${dep.idx}`);
      const existing = byRoute.get(routeKey);
      const currentMinutes = Number.isFinite(dep.minutes) ? dep.minutes : 9999;
      const existingMinutes = existing ? (Number.isFinite(existing.minutes) ? existing.minutes : 9999) : 9999;
      if (!existing || currentMinutes < existingMinutes) {
        byRoute.set(routeKey, dep);
      }
    }
    return [...byRoute.values()].slice(0, 6);
  }, [normalizedDepartures]);

  function routeColorFor(dep) {
    const routeKey = String(dep.route_id || dep.route_short_name || "");
    const match = routeChipList.find((route) => (
      String(route.value || route.label || "") === routeKey ||
      String(route.label || "") === routeKey
    ));
    return match?.color || "var(--teal)";
  }

  return (
    <div className="livePopupPhase4 mapStopPopup">
      <div className="mapStopPopup__header">
        <div className="h3">{stop.stop_name}</div>
        <div className="muted">{stop.stop_id}</div>
        <div className="muted">
          {Number.isFinite(Number(stop.distance_m)) ? `${formatMeters(Number(stop.distance_m))} away` : "Selected stop"}
          {walkMinutes != null ? ` • ${walkMinutes} min walk` : ""}
        </div>
      </div>

      {loading ? <div className="muted">Loading departures…</div> : null}
      {error ? <div className="err">{error}</div> : null}

      {!loading && !error && routeSummaries.length ? (
        <div className="stack" style={{ marginTop: 10 }}>
          <div className="muted">Choose a route to focus the map.</div>
          <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
            {routeSummaries.map((dep) => {
              const routeLabel = dep.route_short_name || dep.route_id || "BUS";
              return (
                <button
                  key={`${stop.stop_id}:${dep.route_id || dep.route_short_name || dep.trip_id || dep.idx}`}
                  className="chip"
                  type="button"
                  onClick={() => onSelectRoute?.(dep.route_id || dep.route_short_name || dep.route_name)}
                  style={{ borderColor: routeColorFor(dep), color: routeColorFor(dep) }}
                >
                  {routeLabel} · {Number.isFinite(dep.minutes) ? `${dep.minutes} min` : "soon"}
                </button>
              );
            })}
          </div>

          <div className="stack">
            {normalizedDepartures.slice(0, 6).map((dep) => {
              const catchability = catchabilityLabel(walkMinutes, dep.minutes);
              const routeLabel = dep.route_short_name || dep.route_name || dep.route_id || "BUS";
              return (
                <div className="stopDetailDeparture" key={`${stop.stop_id}:${dep.trip_id || dep.route_id || dep.route_short_name || dep.idx}`}>
                  <div className="stopDetailDeparture__main">
                    <div className="nearestDeparture__route">
                      <Pill style={{ background: routeColorFor(dep) }}>{routeLabel}</Pill>
                      <div>
                        <div className="h3">{dep.route_name || dep.trip_headsign || routeLabel}</div>
                        <div className="muted">Next bus in {Number.isFinite(dep.minutes) ? `${dep.minutes} min` : dep.departure_time || "—"}</div>
                      </div>
                    </div>
                    <span className={`catchBadge catchBadge--${catchability.tone}`}>{catchability.label}</span>
                  </div>
                  <div className="stopDetailDeparture__meta">
                    <div className="muted">Toward stop {dep.to_stop_id || "—"}</div>
                    <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
                      <button className="chip" type="button" onClick={() => onSelectRoute?.(dep.route_id || dep.route_short_name || dep.route_name)}>Select route</button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {!loading && !error && !routeSummaries.length ? (
        <div className="muted" style={{ marginTop: 10 }}>No upcoming departures returned for this stop.</div>
      ) : null}
    </div>
  );
}

function MapBoundsReporter({ onBoundsChange }) {
  const map = useMap();

  useEffect(() => {
    if (!onBoundsChange) return;
    const report = () => {
      const bounds = map.getBounds();
      onBoundsChange({
        south: bounds.getSouth(),
        west: bounds.getWest(),
        north: bounds.getNorth(),
        east: bounds.getEast(),
        zoom: map.getZoom(),
      });
    };
    report();
    map.on("moveend zoomend", report);
    return () => {
      map.off("moveend zoomend", report);
    };
  }, [map, onBoundsChange]);

  return null;
}

function MapInteractionTracker({ onInteract }) {
  useMapEvents({
    dragstart: onInteract,
    zoomstart: onInteract,
    mousedown: onInteract,
    touchstart: onInteract,
    dblclick: onInteract,
  });
  return null;
}

function MapLocationPicker({ enabled = false, onPick }) {
  useMapEvents({
    click: (event) => {
      if (!enabled) return;
      onPick?.({ lat: event.latlng.lat, lon: event.latlng.lng });
    },
  });

  return null;
}

function Card({ children, onClick, className = "" }) {
  const clickable = Boolean(onClick);
  return (
    <div
      className={`card ${clickable ? "cardButton" : ""} ${className}`}
      onClick={onClick}
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick?.(e);
              }
            }
          : undefined
      }
    >
      {children}
    </div>
  );
}

function AppBar({ title, left, right }) {
  return (
    <div className="appbar appbarV4">
      <div className="appbarSide appbarLeft">{left}</div>
      <div className="appbarTitle appbarTitleV4">
        <img className="appbarLogo" src={brandLogo} alt="VeloCY logo" />
      </div>
      <div className="appbarSide appbarRight">{right}</div>
    </div>
  );
}

const CITY_RAIL_ORDER = ["limassol", "nicosia", "larnaca", "paphos", "famagusta", "national", "pame"];

const PRIMARY_NAV_ITEMS = [
  { k: "home", label: "Home", icon: HomeIcon },
  { k: "planner", label: "Plan", icon: PlanIcon },
  { k: "routes", label: "Routes", icon: RoutesIcon },
  { k: "map", label: "Live", icon: LiveMapIcon },
  { k: "favorites", label: "Saved", icon: HeartIcon },
];

const GUIDE_PREVIEW_DATA = [
  {
    id: "city-guide",
    slug: "city-guide",
    title: "City Guide",
    subtitle: "Old town, waterfront, and the main rider-friendly stops.",
    description: "A transport-first introduction to the current network area with nearby stops and simple trip ideas.",
    category: "City Guides",
    tags: ["walkable", "transit", "must-see"],
    image: "city",
    city: "current",
    network: "current",
    latitude: 34.7071,
    longitude: 33.0226,
    transport: "Nearest stop",
    featured: true,
  },
  {
    id: "local-picks",
    slug: "local-picks",
    title: "Local Picks",
    subtitle: "Popular places that are easy to reach by bus.",
    description: "Useful recommendations with a route-aware view so users can open map or plan a trip without leaving the app.",
    category: "Recommendations",
    tags: ["nearby", "popular", "easy transit"],
    image: "picks",
    city: "current",
    network: "current",
    latitude: 34.6908,
    longitude: 33.0660,
    transport: "Plan trip here",
    featured: true,
  },
  {
    id: "things-to-do",
    slug: "things-to-do",
    title: "Things To Do",
    subtitle: "Quick ideas for a free afternoon or weekend ride.",
    description: "Designed for future content expansion with categories, tags, and transport context ready for real guide data.",
    category: "Things To Do",
    tags: ["weekend", "family", "explore"],
    image: "activities",
    city: "current",
    network: "current",
    latitude: 34.6688,
    longitude: 33.0369,
    transport: "Show on map",
    featured: true,
  },
  {
    id: "food-cafes",
    slug: "food-cafes",
    title: "Food & Drink",
    subtitle: "Cafes, local bites, and easy stop-to-table suggestions.",
    description: "A compact preview card for future guide content that can expand into a richer destination directory.",
    category: "Food & Drink",
    tags: ["cafes", "restaurants", "local"],
    image: "food",
    city: "current",
    network: "current",
    latitude: 34.6727,
    longitude: 33.0447,
    transport: "Routes nearby",
    featured: false,
  },
];

function cityLabelForId(cityId, cities = []) {
  const id = String(cityId || "").toLowerCase();
  const match = (cities || []).find((city) => String(city?.id || "").toLowerCase() === id);
  if (match?.label) {
    if (id === "national") return "Intercity";
    if (id === "pame") return "PAME";
    return match.label;
  }
  if (id === "national") return "Intercity";
  if (id === "pame") return "PAME";
  return String(cityId || "").replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function CityRail({ city, cities = [], onSelectCity }) {
  const orderedCities = useMemo(() => {
    const seen = new Set();
    const items = [];
    for (const id of CITY_RAIL_ORDER) {
      const match = (cities || []).find((entry) => String(entry?.id || "").toLowerCase() === id);
      if (match) {
        items.push(match);
        seen.add(String(match.id).toLowerCase());
      } else {
        items.push({ id, label: cityLabelForId(id, cities) });
        seen.add(id);
      }
    }
    for (const entry of cities || []) {
      const id = String(entry?.id || "").toLowerCase();
      if (!id || seen.has(id)) continue;
      items.push(entry);
    }
    return items;
  }, [cities]);

  return (
    <label className="networkSelectCard" aria-label="Choose network area">
      <span className="networkSelectLabel">Network</span>
      <div className="networkSelectWrap">
        <select
          className="networkSelect"
          value={city}
          onChange={(event) => onSelectCity?.(String(event.target.value).toLowerCase())}
        >
          {orderedCities.map((entry) => {
            const id = String(entry?.id || "").toLowerCase();
            if (!id) return null;
            const label = id === "national" ? "Intercity" : (entry.label || entry.name || cityLabelForId(id, cities));
            return (
              <option key={id} value={id}>{label}</option>
            );
          })}
        </select>
        <span className="networkSelectActive">{cityLabelForId(city, cities)}</span>
      </div>
    </label>
  );
}

function AccountButton({ user, onClick }) {
  const signedIn = Boolean(user);
  const label = signedIn ? (user.name || "Account") : "Login";
  const detail = signedIn ? (user.email || "Profile") : "Sign in";
  return (
    <button type="button" className={`accountButton ${signedIn ? "is-signed-in" : ""}`} onClick={onClick} aria-label={label}>
      <span className="accountButton__avatar" aria-hidden="true">{signedIn ? (String(user.name || "U").slice(0, 1).toUpperCase()) : "👤"}</span>
      <span className="accountButton__copy">
        <strong>{label}</strong>
        <em>{detail}</em>
      </span>
      <span className="accountButton__chev" aria-hidden="true">›</span>
    </button>
  );
}

function GuideCard({ guide, onOpen, onExplore, onPlanTrip, onMap }) {
  const handleOpen = () => onOpen?.(guide);
  return (
    <article
      className={`guideCard guideCard--${guide.image || "city"}`}
      role="button"
      tabIndex={0}
      onClick={handleOpen}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          handleOpen();
        }
      }}
    >
      <div className="guideCard__top">
        <div>
          <span className="guideCard__eyebrow">{guide.category}</span>
          <h3>{guide.title}</h3>
          <p>{guide.subtitle}</p>
        </div>
        <div className="guideCard__badge">{guide.transport}</div>
      </div>
      <div className="guideCard__description">{guide.description}</div>
      <div className="guideCard__transport">{guide.transportLine}</div>
      <div className="guideCard__chips" aria-label={`${guide.title} tags`}>
        {(guide.tags || []).slice(0, 3).map((tag) => (
          <span key={tag}>{tag}</span>
        ))}
      </div>
      <div className="guideCard__actions">
        <button
          type="button"
          className="guideCard__action guideCard__action--primary"
          onClick={(event) => {
            event.stopPropagation();
            onPlanTrip?.(guide);
          }}
        >
          Plan trip here
        </button>
        <button
          type="button"
          className="guideCard__action"
          onClick={(event) => {
            event.stopPropagation();
            onExplore?.(guide);
          }}
        >
          Explore
        </button>
        <button
          type="button"
          className="guideCard__action"
          onClick={(event) => {
            event.stopPropagation();
            onMap?.(guide);
          }}
        >
          Map
        </button>
      </div>
    </article>
  );
}

function GuideDetailScreen({ guide, cityLabel, onBack, onPlanTrip, onMap, onExplore }) {
  if (!guide) return null;
  const heroClass = `guideDetailHero guideDetailHero--${guide.image || "city"}`;
  const transportSummary = guide.transportLine || guide.transport || "Transport info";
  return (
    <div className="shell guideDetailShell">
      <AppBar
        title="Discover Cyprus"
        left={<IconButton onClick={onBack} title="Back">←</IconButton>}
        right={null}
      />
      <Card className={heroClass}>
        <div className="guideDetailHeroTop">
          <div>
            <div className="quickPlannerSheet__eyebrow">{guide.category}</div>
            <div className="guideDetailTitle">{guide.title}</div>
            <div className="muted">{guide.subtitle}</div>
          </div>
          <div className="guideCard__badge guideDetailBadge">{guide.transport}</div>
        </div>
        <p className="guideDetailDescription">{guide.description}</p>
        <div className="guideDetailTransport">{transportSummary}</div>
        <div className="guideCard__chips guideDetailChips">
          {(guide.tags || []).map((tag) => <span key={tag}>{tag}</span>)}
        </div>
      </Card>

      <Card className="guideDetailSection">
        <div className="guideDetailSection__title">Transit ready</div>
        <div className="guideDetailSection__body">
          <div>
            <span>Active area</span>
            <strong>{cityLabel}</strong>
          </div>
          <div>
            <span>Nearest stop</span>
            <strong>{guide.nearestStop?.stop_name || "Not mapped yet"}</strong>
          </div>
          <div>
            <span>Distance</span>
            <strong>{guide.nearestStop ? formatMeters(guide.nearestStop.distance_m) : "—"}</strong>
          </div>
        </div>
      </Card>

      <Card className="guideDetailSection">
        <div className="guideDetailSection__title">What you can do next</div>
        <div className="guideDetailActionGrid">
          <button type="button" className="guideDetailAction guideDetailAction--primary" onClick={() => onPlanTrip?.(guide)}>Plan trip here</button>
          <button type="button" className="guideDetailAction" onClick={() => onMap?.(guide)}>Show on map</button>
          <button type="button" className="guideDetailAction" onClick={() => onExplore?.(guide)}>Open routes</button>
        </div>
      </Card>
    </div>
  );
}

function DiscoverSection({ cityLabel, guides = [], onViewAll, onOpenGuide, onPlanTrip, onExplore, onMap }) {
  return (
    <section className="discoverSection">
      <div className="v4SectionHead discoverSection__head">
        <h2>Discover Cyprus</h2>
        <button type="button" onClick={onViewAll}>View all <span>→</span></button>
      </div>
      <div className="discoverSection__subhead">
        Explore a few transport-aware ideas for the active area, with room to grow into a full guide library later.
      </div>
      <div className="discoverSection__cards">
        {guides.slice(0, 4).map((guide) => (
          <GuideCard
            key={guide.id}
            guide={guide}
            onOpen={onOpenGuide}
            onPlanTrip={onPlanTrip}
            onExplore={onExplore}
            onMap={onMap}
          />
        ))}
      </div>
      <div className="discoverSection__footer">
        Active area: <strong>{cityLabel}</strong>
      </div>
    </section>
  );
}

function Pill({ children, style }) {
  return (
    <span className="pill" style={style}>
      {children}
    </span>
  );
}

function LiveBadge() {
  return (
    <span className="badgeLive">
      <span className="liveDot" />
      Live
    </span>
  );
}

function IconButton({ onClick, children, title }) {
  return (
    <button className="iconBtn" onClick={onClick} title={title} aria-label={title} type="button">
      {children}
    </button>
  );
}

function BottomNav({ tab, setTab }) {
  const items = [
    { k: "home", label: "Home", icon: <HomeIcon /> },
    { k: "planner", label: "Plan", icon: <PlanIcon /> },
    { k: "routes", label: "Routes", icon: <RoutesIcon /> },
    { k: "map", label: "Live", icon: <LiveMapIcon /> },
    { k: "favorites", label: "Saved", icon: <HeartIcon /> },
  ];
  return (
    <nav className="nav" aria-label="Primary navigation">
      <div className="navInner navInner--mobile">
        {items.map((it) => (
          <button
            key={it.k}
            type="button"
            className={`navItem ${tab === it.k ? "active" : ""}`}
            onClick={() => setTab(it.k)}
            aria-current={tab === it.k ? "page" : undefined}
            aria-label={`Open ${it.label}`}
          >
            {it.icon}
            <span>{it.label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}

function RouteChip({ label, active, color, onClick }) {
  return (
    <button type="button" className={`chip ${active ? "active" : ""}`} onClick={onClick}>
      <span className="chipDot" style={{ background: color }} />
      {label}
    </button>
  );
}

function RouteCard({ route, color, isFav, onToggleFav, onOpen }) {
  const short = route.route_short_name || route.route_id || "—";
  const name = routeReadableName(route);
  return (
    <div
      className="routeCard"
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen?.();
        }
      }}
    >
      <div className="routeStripe" style={{ background: color }} />
      <div className="routeMain">
        <div className="routeTop">
          <Pill style={{ background: color }}>{short}</Pill>
          <button
            type="button"
            className={`starBtn ${isFav ? "starOn" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFav();
            }}
            aria-label="Toggle favorite"
            title="Favorite"
          >
            <HeartIcon filled={isFav} />
          </button>
        </div>
        <div className="routeName">{name || "Route"}</div>
        <div className="muted">Pattern ID {route.route_id}</div>
      </div>
    </div>
  );
}

function deriveRouteVariantLabel(route) {
  const longName = (route?.route_long_name || route?.route_desc || "").trim();
  if (!longName) return route?.route_id || "Variant";
  const normalized = longName.replace(/\s+/g, " ");
  const parts = normalized.split(/\s+-\s+/).map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]} → ${parts[parts.length - 1]}`;
  }
  return normalized;
}

function summarizeVariantSet(variants) {
  const labels = variants.map(deriveRouteVariantLabel).filter(Boolean);
  const unique = Array.from(new Set(labels));
  if (!unique.length) return "No variant details";
  if (unique.length === 1) return unique[0];
  if (unique.length === 2) return `${unique[0]} • ${unique[1]}`;
  return `${unique[0]} • ${unique[1]} +${unique.length - 2} more`;
}

function groupRoutesForDisplay(routes) {
  const groups = new Map();
  for (const route of routes || []) {
    const short = (route?.route_short_name || route?.route_id || "—").toString().trim() || "—";
    if (!groups.has(short)) groups.set(short, []);
    groups.get(short).push(route);
  }
  return Array.from(groups.entries())
    .map(([short, variants]) => ({
      lineId: short,
      variants: variants.slice().sort((a, b) => {
        const al = (a?.route_long_name || a?.route_desc || a?.route_id || "").toString();
        const bl = (b?.route_long_name || b?.route_desc || b?.route_id || "").toString();
        return al.localeCompare(bl, undefined, { numeric: true, sensitivity: "base" });
      }),
    }))
    .sort((a, b) => a.lineId.localeCompare(b.lineId, undefined, { numeric: true, sensitivity: "base" }));
}


function MiniMapPreview({
  stops = [],
  vehicles = [],
  selectedStops = [],
  center = [34.707, 33.022],
  onOpenMap,
  title = "Transit map",
  subtitle = "Stops and live vehicles",
}) {
  const normalizedSelected = useMemo(
    () => selectedStops.map(normalizeStopPoint).filter(Boolean),
    [selectedStops]
  );
  const focus = normalizedSelected[0] || null;
  const mapCenter = focus ? [focus.lat, focus.lon] : center;
  const previewStops = useMemo(() => {
    const selectedIds = new Set(normalizedSelected.map((s) => s.stop_id));
    const base = (stops || [])
      .map(normalizeStopPoint)
      .filter(Boolean)
      .filter((s) => !selectedIds.has(s.stop_id))
      .slice(0, 90);
    return [...normalizedSelected, ...base];
  }, [stops, normalizedSelected]);

  const previewVehicles = useMemo(() => {
    return (vehicles || [])
      .map((v) => {
        const lat = Number(v.lat ?? v.latitude);
        const lon = Number(v.lon ?? v.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        return { ...v, lat, lon };
      })
      .filter(Boolean)
      .slice(0, 8);
  }, [vehicles]);

  return (
    <div className="miniMapPanel">
      <MapContainer
        center={mapCenter}
        zoom={focus ? 15 : 12}
        minZoom={9}
        maxZoom={18}
        zoomControl={false}
        attributionControl={false}
        dragging={true}
        scrollWheelZoom={false}
        doubleClickZoom={false}
        style={{ height: "100%", width: "100%" }}
      >
        <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <RecenterMap target={focus} zoom={focus ? 15 : 12} />
        {previewStops.map((s) => {
          const selected = normalizedSelected.some((sel) => sel.stop_id === s.stop_id);
          return (
            <CircleMarker
              key={`mini:${s.stop_id}`}
              center={[s.lat, s.lon]}
              radius={selected ? 9 : 3.4}
              pathOptions={{
                color: selected ? "#FF8A00" : "#1E56DB",
                weight: selected ? 3 : 1,
                opacity: selected ? 1 : 0.55,
                fillColor: selected ? "#F59E0B" : "#1E56DB",
                fillOpacity: selected ? 0.72 : 0.24,
              }}
            >
              <Popup>
                <b>{s.stop_name}</b>
                <div className="muted">{s.stop_id}</div>
              </Popup>
            </CircleMarker>
          );
        })}
        {previewVehicles.map((v, idx) => {
          const label = String(v.route_short_name ?? v.route ?? v.route_id ?? "BUS");
          return (
            <Marker
              key={`miniBus:${v.vehicle_id || v.id || idx}`}
              position={[v.lat, v.lon]}
              icon={createBusIcon({ label, dotColor: "#22C55E", active: false })}
            >
              <Popup>
                <div className="rowLeft"><Pill>{label}</Pill><LiveBadge /></div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
      <div className="miniMapPanel__overlay">
        <div>
          <div className="miniMapPanel__title">{title}</div>
          <div className="miniMapPanel__subtitle">{subtitle}</div>
        </div>
        <button className="miniMapPanel__button" type="button" onClick={onOpenMap}>Open map</button>
      </div>
    </div>
  );
}

function HomeScreen({
  city,
  cities,
  setCity,
  onAccountClick,
  tripPresets = [],
  onUseTripPreset,
  kpis,
  goPlanner,
  goRoutes,
  goMap,
  goFavorites,
  goAlarm,
  goPanic,
  nearestBoard,
  nearestLoading,
  nearestError,
  requestNearby,
  locationPermission,
  userLocation,
  openStopDetail,
  stops,
  allStops = [],
  routes = [],
  allRoutes = [],
  favorites = [],
  vehicles,
  fromQuery,
  toQuery,
  defaultCenter,
  onOpenGuide,
  onOpenFavorite,
  onOpenRoute,
  onUseDestination,
}) {
  const [homeSearch, setHomeSearch] = useState("");
  const networkStops = allStops.length ? allStops : stops;
  const networkRoutes = allRoutes.length ? allRoutes : routes;
  const activeCityLabel = cityLabelForId(city, cities);
  const nearestPreview = nearestBoard?.slice(0, 2) || [];
  const livePreview = (vehicles || []).slice(0, 3);
  const featuredStops = nearestBoard?.length
    ? nearestBoard.map(normalizeStopPoint).filter(Boolean)
    : (networkStops || []).map(normalizeStopPoint).filter(Boolean).slice(0, 5);
  const locationError = nearestError && /location|geolocation|gps|https/i.test(nearestError) ? nearestError : "";
  const discoverGuides = useMemo(() => {
    const activeStops = networkStops.length ? networkStops : stops;
    return GUIDE_PREVIEW_DATA.map((guide) => {
      const lat = Number(guide.latitude);
      const lon = Number(guide.longitude);
      const nearestStop = Number.isFinite(lat) && Number.isFinite(lon)
        ? nearestStopToPoint(activeStops, lat, lon)
        : null;
      return {
        ...guide,
        cityLabel: guide.city === "current" ? activeCityLabel : cityLabelForId(guide.city, cities),
        networkLabel: guide.network === "current" ? activeCityLabel : cityLabelForId(guide.network, cities),
        nearestStop,
        transportLine: nearestStop
          ? `${guide.transport} • ${nearestStop.stop_name} (${formatMeters(nearestStop.distance_m)} away)`
          : `${guide.transport} • tap to plan a trip`,
      };
    });
  }, [activeCityLabel, cities, networkStops, stops]);

  const routeFallbackCards = useMemo(() => {
    return (routes || []).slice(0, 2).map((route, idx) => ({
      kind: "route",
      id: `route-card:${route.route_id || idx}`,
      route,
      label: routePublicLabel(route),
      title: routeReadableName(route),
      subtitle: routeLongName(route) || "Tap to view route",
      distance: idx === 0 ? "Live route" : "Route line",
      minutes: livePreview[idx]?.minutes ?? null,
      tone: idx === 0 ? "cyan" : "lime",
      onClick: () => onOpenRoute(route),
    }));
  }, [routes, livePreview, onOpenRoute]);

  const nearbyCards = useMemo(() => {
    const cards = [];
    for (const stop of nearestPreview) {
      const dep = stop.departures?.[0];
      cards.push({
        kind: "nearby",
        id: `near:${stop.stop_id}`,
        label: dep?.route_short_name || dep?.route_id || "BUS",
        title: dep?.route_name || dep?.trip_headsign || stop.stop_name || "Nearby bus",
        subtitle: stop.stop_name || "Closest stop",
        distance: Number.isFinite(stop.distance_m) ? `${formatMeters(stop.distance_m)} away` : "Nearby stop",
        minutes: Number.isFinite(dep?.minutes) ? dep.minutes : null,
        tone: cards.length === 0 ? "cyan" : "lime",
        onClick: () => openStopDetail(stop),
      });
    }
    return cards.length ? cards.slice(0, 2) : routeFallbackCards;
  }, [nearestPreview, routeFallbackCards, openStopDetail]);

  const homeSuggestions = useMemo(() => {
    const q = normalizeSearchText(homeSearch);
    if (!q) return [];
    const items = [];
    for (const favorite of favorites || []) {
      const label = favorite.nickname || routeReadableName(favorite);
      const officialName = routeReadableName(favorite);
      const cityLabel = favorite.city ? cityLabelForId(favorite.city, cities) : "";
      const hay = normalizeSearchText(`${label} ${officialName} ${favorite.route_short_name || ""} ${favorite.route_long_name || ""} ${favorite.route_id || ""} ${favorite.city || ""} ${cityLabel}`);
      if (hay.includes(q)) items.push({ kind: "favorite", id: `fav:${favorite.city}:${favorite.route_id}`, label, subtitle: cityLabel ? `${officialName} • ${cityLabel}` : officialName, favorite });
    }
    for (const route of networkRoutes || []) {
      const label = routeReadableName(route);
      const hay = normalizeSearchText(`${label} ${routePublicLabel(route)} ${routeLongName(route)} ${route.route_id}`);
      if (hay.includes(q)) items.push({ kind: "route", id: `route:${route.route_id}`, label, subtitle: route.city ? `${route.route_id} • ${cityLabelForId(route.city, cities)}` : route.route_id, route });
    }
    for (const item of buildLocationSuggestions(networkStops, homeSearch, "").slice(0, 4)) {
      items.push({ ...item, kind: "destination", id: `dest:${item.id}`, label: item.label, subtitle: `Destination • ${item.subtitle}` });
    }
    return items.slice(0, 8);
  }, [homeSearch, favorites, networkRoutes, networkStops]);

  const homeHeroStats = useMemo(() => [
    {
      label: "Stops",
      value: kpis?.stops ?? 0,
      meta: nearestBoard?.length ? "near you" : "network total",
    },
    {
      label: "Routes",
      value: kpis?.routes ?? 0,
      meta: routeFallbackCards.length ? "featured below" : "ready to browse",
    },
    {
      label: "Live buses",
      value: livePreview.length,
      meta: nearestLoading ? "updating" : "refreshing automatically",
    },
  ], [kpis, nearestBoard, routeFallbackCards.length, livePreview.length, nearestLoading]);

  function chooseHomeSuggestion(item) {
    setHomeSearch("");
    if (item.kind === "favorite") onOpenFavorite(item.favorite);
    else if (item.kind === "route") onOpenRoute(item.route);
    else onUseDestination(item);
  }

  function openGuideInPlanner(guide) {
    onUseDestination({
      label: guide.title,
      subtitle: guide.subtitle,
      stop: guide.nearestStop || null,
    });
  }

  return (
    <div className="shell v4HomeExact">
      <header className="homeHeaderStack">
        <div className="homeBrandRow">
          <div className="homeBrandLockup">
            <img className="v4HeroLogo homeBrandRow__logo" src={brandLogo} alt="VeloCY Transport" />
            <div className="homeBrandLockup__copy">
              <span>Cyprus transit, refined</span>
              <strong>{activeCityLabel}</strong>
            </div>
          </div>
          <AccountButton user={null} onClick={onAccountClick} />
        </div>

        <CityRail city={city} cities={cities} onSelectCity={setCity} />
      </header>

      <section className="homeHeroCard card">
        <div className="homeHeroTop">
          <div className="homeHeroCopy">
            <div className="sectionEyebrow">CITY COMMAND CENTER</div>
            <h1>Plan, track, and save the next ride without losing context.</h1>
            <p>
              Start with the next bus, jump into the live map, or open a saved route in one tap.
            </p>
          </div>
          <div className="homeHeroBadge homeHeroBadge--brand">
            <span className="homeHeroBadge__label">Active area</span>
            <strong>{activeCityLabel}</strong>
            <p>Live routing, wayfinding, and saved trips tuned for the current feed.</p>
          </div>
        </div>

        <div className="homeHeroStats" aria-label="Transit snapshot">
          {homeHeroStats.map((item) => (
            <div key={item.label} className="homeHeroStat">
              <span>{item.label}</span>
              <strong>{item.value}</strong>
              <em>{item.meta}</em>
            </div>
          ))}
        </div>

        <div className="homeHeroActions">
          <button className="btn homeHeroPrimary" type="button" onClick={goPlanner}>Plan trip</button>
          <button className="chip homeHeroSecondary" type="button" onClick={goMap}>Live map</button>
          <button className="chip homeHeroSecondary" type="button" onClick={() => goFavorites?.()}>Saved routes</button>
          <button className="chip homeHeroSecondary" type="button" onClick={requestNearby}>Nearby stops</button>
        </div>

        <div className={`homeHeroSupport ${locationPermission === "granted" ? "is-good" : locationPermission === "denied" ? "is-bad" : "is-neutral"}`}>
          <span>{locationPermissionLabel(locationPermission)}</span>
          <p>{locationHelpText(locationPermission)}</p>
        </div>
      </section>

      <Card className="v4SearchCard">
        <div className="v4SearchRow">
          <SearchIcon />
          <input
            className="v4SearchInput"
            placeholder="Where do you want to go?"
            value={homeSearch}
            onChange={(event) => setHomeSearch(event.target.value)}
          />
          <button className="v4PlusButton" type="button" onClick={requestNearby} aria-label="Use my location">+</button>
        </div>
        {homeSuggestions.length ? (
          <div className="homeSearchResults v4SearchResults">
            {homeSuggestions.map((item) => (
              <button key={item.id} type="button" className="homeSearchResult" onClick={() => chooseHomeSuggestion(item)}>
                <strong>{item.label}</strong><span>{item.subtitle}</span><em>{item.kind}</em>
              </button>
            ))}
          </div>
        ) : homeSearch ? <div className="muted homeSearchEmpty">No local match yet. Try a route number, stop, city, village, or saved favourite name.</div> : null}
      </Card>

      <DiscoverSection
        cityLabel={activeCityLabel}
        guides={discoverGuides}
        onViewAll={() => onOpenGuide?.(discoverGuides[0])}
        onOpenGuide={onOpenGuide}
        onPlanTrip={openGuideInPlanner}
        onExplore={(guide) => {
          if (guide.network && guide.network !== "current") setCity(guide.network);
          goRoutes();
        }}
        onMap={() => goMap()}
      />

      <section className="v4Section">
        <div className="v4SectionHead">
          <h2>Nearby Buses</h2>
          <button type="button" onClick={requestNearby}>{nearestLoading ? "Checking…" : "View all"} <span>→</span></button>
        </div>
        {nearestError ? <div className="err nearestHero__error">{nearestError}</div> : null}
        <div className="v4NearbyStack">
          {(nearbyCards.length ? nearbyCards : [{ id: "empty", label: "—", title: "No nearby bus yet", subtitle: "Tap View all to use your location", distance: "Location needed", minutes: null, tone: "cyan", onClick: requestNearby }]).map((card) => (
            <button className={`v4NearbyBusCard v4NearbyBusCard--${card.tone || "cyan"}`} type="button" key={card.id} onClick={card.onClick}>
              <span className="v4RouteBadge">{card.label}</span>
              <span className="v4BusCopy"><strong>{card.title}</strong><em>{card.subtitle}</em><small>📍 {card.distance}</small></span>
              <span className="v4EtaBlock"><strong>{Number.isFinite(card.minutes) ? card.minutes : "—"}</strong><em>min</em><small>⌁</small></span>
              <span className="v4Chev">›</span>
            </button>
          ))}
        </div>
      </section>

      <section className="v4Section">
        <div className="v4SectionHead">
          <h2>Live Map</h2>
          <button type="button" onClick={goMap}>Open map <span>→</span></button>
        </div>
        <div className="v4MapCard">
          <MiniMapPreview
            stops={featuredStops.length ? featuredStops : stops}
            vehicles={vehicles}
            center={defaultCenter}
            onOpenMap={goMap}
            title={nearbyCards[0]?.title || "Live route preview"}
            subtitle={nearbyCards[0]?.subtitle || `${kpis.stops || 0} stops available`}
          />
        </div>
      </section>
    </div>
  );
}

function PlannerScreen({
  city,
  cities,
  setCity,
  tripPresets = [],
  onUseTripPreset,
  onSaveTripPreset,
  onDeleteTripPreset,
  stops,
  allStops = [],
  vehicles,
  defaultCenter,
  runPlan,
  plan,
  error,
  loadingPlan,
  fromStop,
  toStop,
  setFromStop,
  setToStop,
  fromQuery,
  toQuery,
  setFromQuery,
  setToQuery,
  arrivalBy,
  setArrivalBy,
  onUseNearestFrom,
  onSwapStops,
  recentStops,
  journeyPreference,
  setJourneyPreference,
  walkingSpeedMpm,
  maxWalkDistanceM,
  setMaxWalkDistanceM,
  onBack,
  onOpenRouteFromPlan,
  onViewMapFromPlan,
  onSharePlan,
  onShareFollow,
  onPanic,
  onStartJourney,
  accessibilityMode,
}) {
  const [activeField, setActiveField] = useState(null);
  const [timeMode, setTimeMode] = useState("nextBus");
  const [includeWalking, setIncludeWalking] = useState(true);
  const [rainSafeMode, setRainSafeMode] = useState(() => {
    try {
      return localStorage.getItem("velocy45:rain_safe_mode") === "true";
    } catch {
      return false;
    }
  });
  const [walkWaitBias, setWalkWaitBias] = useState(() => {
    try {
      return Number(localStorage.getItem("velocy45:walk_wait_bias") || 50);
    } catch {
      return 50;
    }
  });
  const [fromPin, setFromPin] = useState(null);
  const [toPin, setToPin] = useState(null);
  const [weatherSummary, setWeatherSummary] = useState(null);
  const [weatherError, setWeatherError] = useState("");
  const [trafficAdvice, setTrafficAdvice] = useState(null);
  const [trafficLoading, setTrafficLoading] = useState(false);
  const [rescueMode, setRescueMode] = useState(false);
  const fromInputRef = useRef(null);
  const toInputRef = useRef(null);
  const lastNonOneBusPreferenceRef = useRef(journeyPreference);

  useEffect(() => {
    if (journeyPreference !== "one_bus") lastNonOneBusPreferenceRef.current = journeyPreference;
  }, [journeyPreference]);

  const plannerStops = allStops.length ? allStops : stops;
  const selectedFrom = useMemo(() => plannerStops.find((s) => (s.stop_id || s.id) === fromStop) || null, [plannerStops, fromStop]);
  const selectedTo = useMemo(() => plannerStops.find((s) => (s.stop_id || s.id) === toStop) || null, [plannerStops, toStop]);
  const selectedMapStops = useMemo(() => [selectedFrom, selectedTo].filter(Boolean), [selectedFrom, selectedTo]);
  const fromSuggestions = useMemo(() => buildLocationSuggestions(plannerStops, fromQuery, toStop), [plannerStops, fromQuery, toStop]);
  const toSuggestions = useMemo(() => buildLocationSuggestions(plannerStops, toQuery, fromStop), [plannerStops, toQuery, fromStop]);
  const wetWeatherMode = rainSafeMode && ["Rain", "Storm", "Fog"].includes(weatherSummary?.label || "");
  const normalizedWalkWaitBias = Math.max(0, Math.min(100, Number(walkWaitBias) || 50));

  const baseItineraries = useMemo(() => {
    if (Array.isArray(plan?.alternatives) && plan.alternatives.length) return plan.alternatives;
    if (plan?.legs?.length) {
      return [{
        kind: "fastest",
        title: "Best available itinerary",
        summary: null,
        legs: plan.legs,
        total_travel_minutes: plan.total_travel_minutes ?? 0,
        transfer_count: Math.max(0, plan.legs.length - 1),
        walking_minutes: Math.max(0, plan.legs.length - 1) * 4,
      }];
    }
    return [];
  }, [plan]);

  const itineraries = useMemo(() => {
    let copy = [...baseItineraries];
    if (journeyPreference === "one_bus") {
      copy = copy.filter((item) => (item.transfer_count ?? Math.max(0, (item.legs || []).length - 1)) === 0);
    }
    const preference = wetWeatherMode ? "least_walking" : journeyPreference;
    const bias = normalizedWalkWaitBias / 100;
    const weights = {
      time: 1.15,
      walk: 1.0,
      transfers: 4.5,
    };
    if (preference === "fastest") {
      weights.time = 2.0;
      weights.walk = 0.85;
      weights.transfers = 3.5;
    } else if (preference === "fewest_transfers") {
      weights.time = 1.1;
      weights.walk = 1.0;
      weights.transfers = 7.0;
    } else if (preference === "least_walking") {
      weights.time = 0.95;
      weights.walk = 2.0;
      weights.transfers = 4.0;
    } else if (preference === "multiple_buses") {
      weights.time = 1.55;
      weights.walk = 1.05;
      weights.transfers = 2.5;
    } else if (preference === "one_bus") {
      weights.time = 1.75;
      weights.walk = 1.15;
      weights.transfers = 0;
    }
    weights.walk += (bias - 0.5) * 1.4;
    weights.time += (0.5 - bias) * 0.8;
    copy.sort((a, b) => {
      const score = (item) => {
        const total = Number(item.total_travel_minutes ?? 9999);
        const walk = Number(item.walking_minutes ?? 0);
        const transfers = Number(item.transfer_count ?? Math.max(0, (item.legs || []).length - 1));
        const oneBusBonus = preference === "one_bus" && transfers === 0 ? -10 : 0;
        return total * weights.time + walk * weights.walk + transfers * weights.transfers + oneBusBonus;
      };
      const scoreDiff = score(a) - score(b);
      if (Math.abs(scoreDiff) > 0.001) return scoreDiff;
      return (a.total_travel_minutes ?? 9999) - (b.total_travel_minutes ?? 9999);
    });
    return copy;
  }, [baseItineraries, journeyPreference, wetWeatherMode, normalizedWalkWaitBias]);

  const planSummary = useMemo(() => {
    const firstItinerary = itineraries[0];
    if (!firstItinerary?.legs?.length) return null;
    const firstLeg = firstItinerary.legs[0];
    const lastLeg = firstItinerary.legs[firstItinerary.legs.length - 1];
    return {
      departureLabel: formatPlannerDateTime(firstLeg.departure_time),
      arrivalLabel: formatPlannerDateTime(lastLeg.arrival_time),
      totalMinutes: firstItinerary.total_travel_minutes ?? 0,
      transferCount: firstItinerary.transfer_count ?? Math.max(0, firstItinerary.legs.length - 1),
      legsCount: firstItinerary.legs.length,
      firstRoute: firstLeg.route_name || firstLeg.route_id || "Bus",
      startName: firstLeg.from_stop?.name || firstLeg.from_stop?.id || "Origin",
      endName: lastLeg.to_stop?.name || lastLeg.to_stop?.id || "Destination",
    };
  }, [itineraries]);

  const walkStats = useMemo(() => {
    const selected = itineraries[0];
    if (selected?.legs?.length) {
      const first = selected.legs[0];
      const last = selected.legs[selected.legs.length - 1];
      return estimateWalkStats(first.from_stop, last.to_stop, selected.walking_minutes);
    }
    return estimateWalkStats(selectedFrom, selectedTo, null);
  }, [itineraries, selectedFrom, selectedTo]);
  const walkOnlyWarning = useMemo(() => {
    const warnings = Array.isArray(plan?.warnings) ? plan.warnings : [];
    return warnings.find((warning) => /walk/i.test(warning) && /(250|short|under)/i.test(warning)) || "";
  }, [plan]);
  const walkOnlyResult = useMemo(() => {
    if (planSummary || !walkOnlyWarning || selectedFrom && selectedTo && !Number.isFinite(Number(walkStats.distanceMeters))) return null;
    return {
      distanceMeters: walkStats.distanceMeters,
      walkingMinutes: walkStats.walkingMinutes ?? 0,
      startName: selectedFrom?.stop_name || selectedFrom?.name || fromQuery || "Origin",
      endName: selectedTo?.stop_name || selectedTo?.name || toQuery || "Destination",
    };
  }, [planSummary, walkOnlyWarning, walkStats, selectedFrom, selectedTo, fromQuery, toQuery]);
  const plannerReady = Boolean(fromStop && toStop);
  const plannerMissing = [
    !fromStop ? "origin" : null,
    !toStop ? "destination" : null,
  ].filter(Boolean);
  const plannerModeLabel = timeMode === "nextBus"
    ? "Next bus"
    : `Arrive by ${formatPlannerDateTime(arrivalBy) || "selected time"}`;
  const plannerStatusTone = plannerReady ? "good" : "warn";
  const plannerStatusLabel = plannerReady ? "Ready to plan" : "Choose both stops";
  const plannerStatusHint = plannerReady
    ? "Next Bus is the default. Plan Trip will compare live and scheduled options, keep walking short, and fall back to the next available bus when needed."
    : "Pick an origin and destination, or use your location to fill the origin.";

  const recentOriginStops = useMemo(
    () => recentStops.filter((s) => s.stop_id !== toStop).slice(0, 4),
    [recentStops, toStop]
  );
  const recentDestinationStops = useMemo(
    () => recentStops.filter((s) => s.stop_id !== fromStop).slice(0, 4),
    [recentStops, fromStop]
  );

  const groupedFromSuggestions = useMemo(() => {
    const items = fromSuggestions || [];
    return {
      recent: recentOriginStops
        .map((stop) => ({
          kind: "recent",
          id: `recent-from:${stop.stop_id}`,
          label: stop.stop_name || stop.name || stop.stop_id || stop.id,
          subtitle: `Recent stop • ${stop.stop_id || stop.id}`,
          stop,
        }))
        .filter((entry) => entry.label),
      places: items.filter((item) => item.kind === "place"),
      stops: items.filter((item) => item.kind === "stop"),
    };
  }, [fromSuggestions, recentOriginStops]);

  const groupedToSuggestions = useMemo(() => {
    const items = toSuggestions || [];
    return {
      recent: recentDestinationStops
        .map((stop) => ({
          kind: "recent",
          id: `recent-to:${stop.stop_id}`,
          label: stop.stop_name || stop.name || stop.stop_id || stop.id,
          subtitle: `Recent stop • ${stop.stop_id || stop.id}`,
          stop,
        }))
        .filter((entry) => entry.label),
      places: items.filter((item) => item.kind === "place"),
      stops: items.filter((item) => item.kind === "stop"),
    };
  }, [toSuggestions, recentDestinationStops]);

  const plannerSteps = useMemo(() => {
    const stepOneDone = Boolean(fromStop);
    const stepTwoDone = Boolean(toStop);
    const stepThreeReady = plannerReady;
    const stepFourReady = Boolean(planSummary || walkOnlyResult || error);
    return [
      { key: "from", label: "From", state: stepOneDone ? "done" : activeField === "from" ? "active" : "idle" },
      { key: "to", label: "To", state: stepTwoDone ? "done" : activeField === "to" ? "active" : "idle" },
      { key: "time", label: "When", state: timeMode === "arriveBy" || timeMode === "nextBus" ? "done" : "idle" },
      { key: "review", label: "Review", state: stepFourReady ? "done" : stepThreeReady ? "active" : "idle" },
    ];
  }, [activeField, fromStop, toStop, planSummary, walkOnlyResult, error, plannerReady, timeMode]);

  const compareOptions = useMemo(() => {
    return itineraries.slice(0, 5).map((itinerary, index) => {
      const firstLeg = itinerary.legs?.[0];
      const lastLeg = itinerary.legs?.[itinerary.legs.length - 1];
      const confidence = calculateRouteConfidence(itinerary, vehicles);
      const kindLabel = itinerary.kind === "nearby_stop_one_bus"
        ? "Nearby stop + one bus"
        : itinerary.kind === "least_walking"
          ? "Least walking"
          : itinerary.kind === "fewest_transfers"
            ? "Fewest transfers"
            : itinerary.kind === "fastest"
              ? "Fastest"
              : itinerary.kind || "Route option";
      return {
        id: `${itinerary.kind || "option"}:${index}`,
        rank: index + 1,
        title: itinerary.title || `Option ${index + 1}`,
        kindLabel,
        route: firstLeg?.route_name || firstLeg?.route_id || "Bus",
        duration: itinerary.total_travel_minutes ?? 0,
        transfers: itinerary.transfer_count ?? Math.max(0, itinerary.legs?.length - 1 || 0),
        walking: itinerary.walking_minutes ?? 0,
        walkingDistance: itinerary.walking_distance_m ?? 0,
        arrival: formatPlannerDateTime(lastLeg?.arrival_time) || "—",
        confidence: confidence.label,
        tone: confidence.tone,
        itinerary,
      };
    });
  }, [itineraries, vehicles]);

  function renderHighlight(text, query) {
    const value = String(text || "");
    const needle = normalizeSearchText(query);
    if (!needle) return value;
    const hay = normalizeSearchText(value);
    const idx = hay.indexOf(needle);
    if (idx < 0) return value;
    return (
      <>
        {value.slice(0, idx)}
        <mark>{value.slice(idx, idx + needle.length)}</mark>
        {value.slice(idx + needle.length)}
      </>
    );
  }

  function renderSuggestionGroup(title, items, query, emptyText) {
    if (!items.length) {
      return <div className="plannerSuggestionGroup plannerSuggestionGroup--empty"><div className="muted">{emptyText}</div></div>;
    }
    return (
      <div className="plannerSuggestionGroup">
        <div className="plannerSuggestionGroup__title">{title}</div>
        <div className="plannerSuggestionGroup__list">
          {items.map((item) => (
            <button key={item.id} className="plannerSuggestion" type="button" onClick={() => selectSuggestion(item, activeField)}>
              <div className="plannerSuggestion__main">
                <div className="h3">{renderHighlight(item.label, query)}</div>
                <div className="muted">{renderHighlight(item.subtitle, query)}</div>
              </div>
              <span className="plannerSuggestion__action">{item.kind === "recent" ? "Recent" : "Use"}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  function clearPlannerField(field) {
    if (field === "from") {
      setFromStop("");
      setFromQuery("");
      setFromPin(null);
    } else {
      setToStop("");
      setToQuery("");
      setToPin(null);
    }
    setActiveField(field);
  }

  useEffect(() => {
    const point = normalizeStopPoint(selectedFrom || selectedTo);
    if (!point) {
      setWeatherSummary(null);
      setWeatherError("");
      return;
    }
    let cancelled = false;
    async function loadWeather() {
      setWeatherError("");
      try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(point.lat)}&longitude=${encodeURIComponent(point.lon)}&current=temperature_2m,relative_humidity_2m,weather_code`;
        const payload = await fetchJSON(url);
        if (cancelled) return;
        const current = payload?.current || {};
        setWeatherSummary({
          temperature: Number(current.temperature_2m),
          humidity: Number(current.relative_humidity_2m),
          label: weatherCodeLabel(current.weather_code),
        });
      } catch {
        if (!cancelled) {
          setWeatherSummary(null);
          setWeatherError("Weather unavailable");
        }
      }
    }
    loadWeather();
    return () => { cancelled = true; };
  }, [selectedFrom, selectedTo]);

  useEffect(() => {
    const itinerary = itineraries[0];
    const points = journeyTrafficPoints(itinerary);
    if (!points) {
      setTrafficAdvice(null);
      setTrafficLoading(false);
      return;
    }
    let cancelled = false;
    async function loadTrafficAdvice() {
      setTrafficLoading(true);
      try {
        const payload = await fetchJSON(`${API_BASE}/traffic-advisory`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            origin: { lat: points.origin.lat, lon: points.origin.lon },
            destination: { lat: points.destination.lat, lon: points.destination.lon },
            waypoints: points.waypoints || [],
            route_label: itinerary?.legs?.[0]?.route_name || itinerary?.legs?.[0]?.route_id || "bus route",
          }),
        });
        if (!cancelled) setTrafficAdvice(payload);
      } catch (e) {
        if (!cancelled) setTrafficAdvice({ severity: "neutral", title: "Traffic advisory unavailable", message: e.message || "Could not check current traffic conditions.", source: "VeloCY" });
      } finally {
        if (!cancelled) setTrafficLoading(false);
      }
    }
    loadTrafficAdvice();
    return () => { cancelled = true; };
  }, [itineraries]);

  function selectSuggestion(item, target) {
    const stop = item?.stop || item;
    if (!stop) return;
    const id = stop.stop_id || stop.id;
    const label = item?.kind === "place"
      ? `${item.label} · ${stop.stop_name || stop.name || id}`
      : (stop.stop_name || stop.name || id);
    if (target === "from") {
      setFromStop(id);
      setFromQuery(label);
      if (item?.kind === "place") setFromPin({ lat: item.place.lat, lon: item.place.lon, nearest: stop });
    } else {
      setToStop(id);
      setToQuery(label);
      if (item?.kind === "place") setToPin({ lat: item.place.lat, lon: item.place.lon, nearest: stop });
    }
    setActiveField(null);
  }

  function handlePinPick(result) {
    if (!result?.nearest) return;
    if (activeField === "to") {
      setToPin(result);
      setToStop(result.nearest.stop_id);
      setToQuery(`Map pin · ${result.nearest.stop_name}`);
    } else {
      setFromPin(result);
      setFromStop(result.nearest.stop_id);
      setFromQuery(`Map pin · ${result.nearest.stop_name}`);
    }
  }

  function submitPlan({ mode = timeMode, walking = includeWalking, preference = journeyPreference, arrival = arrivalBy } = {}) {
    let requestedArrival = arrival;
    if (mode === "nextBus") {
      requestedArrival = toDatetimeLocalValue(new Date(Date.now() + 6 * 60 * 60 * 1000));
      setArrivalBy(requestedArrival);
    }
    runPlan(requestedArrival, walking, preference, mode);
  }

  function handlePlanSubmit() {
    submitPlan();
  }

  function retryWithWalking() {
    if (!includeWalking) setIncludeWalking(true);
    submitPlan({ walking: true });
  }

  function retryWithNextBus() {
    setTimeMode("nextBus");
    submitPlan({ mode: "nextBus" });
  }

  function toggleOneBusQuickFilter() {
    if (journeyPreference === "one_bus") {
      setJourneyPreference(lastNonOneBusPreferenceRef.current || "fastest");
    } else {
      setJourneyPreference("one_bus");
    }
  }

  function toggleRescueMode() {
    setRescueMode((prev) => !prev);
    if (!plan) retryWithNextBus();
  }

  function openPlannerField(field) {
    setActiveField(field);
    window.requestAnimationFrame(() => {
      if (field === "from") fromInputRef.current?.focus();
      if (field === "to") toInputRef.current?.focus();
    });
  }

  return (
    <div className="shell plannerPhase2Shell">
      <AppBar
        title="Trip Planner"
        left={<IconButton onClick={onBack} title="Back">←</IconButton>}
        right={null}
      />

      <CityRail city={city} cities={cities} onSelectCity={setCity} />

      <TripPresetRail
        presets={tripPresets}
        onUsePreset={onUseTripPreset}
        onSaveCurrent={onSaveTripPreset}
        onDeletePreset={onDeleteTripPreset}
        canSaveCurrent={Boolean(fromStop && toStop)}
        emptyHint="Save current planner routes here. Home → Work and School → Home stay pinned at the top."
      />

      <Card className="plannerTripSummaryCard">
        <div className="plannerTripSummaryCard__top">
          <div>
            <div className="sectionEyebrow">TRIP AT A GLANCE</div>
            <div className="h2">Keep the planner focused on the next decision.</div>
            <div className="muted">{plannerStatusHint}</div>
          </div>
          <span className={`statusPill statusPill--${plannerStatusTone}`}>{plannerStatusLabel}</span>
        </div>
        <div className="plannerTripSummaryGrid">
          <div className="plannerTripSummaryChip">
            <span>From</span>
            <strong>{selectedFrom?.stop_name || fromQuery || "Not set"}</strong>
          </div>
          <div className="plannerTripSummaryChip">
            <span>To</span>
            <strong>{selectedTo?.stop_name || toQuery || "Not set"}</strong>
          </div>
          <div className="plannerTripSummaryChip">
            <span>Mode</span>
            <strong>{plannerModeLabel}</strong>
          </div>
          <div className="plannerTripSummaryChip">
            <span>Preference</span>
            <strong>{journeyPreference.replace(/_/g, " ")}</strong>
          </div>
        </div>
        <div className="plannerTripSummaryActions">
          <button className="chip" type="button" onClick={onUseNearestFrom}>Use my location</button>
          <button className="chip" type="button" onClick={onSwapStops} disabled={!fromStop || !toStop}>Swap stops</button>
          <button className="chip" type="button" onClick={onSaveTripPreset} disabled={!plannerReady}>Save trip</button>
        </div>
        {plannerMissing.length ? <div className="plannerTripSummaryNote">Still need: {plannerMissing.join(" and ")}.</div> : null}
      </Card>

      <div className="plannerStepRail" aria-label="Planner steps">
        {plannerSteps.map((step) => (
          <div key={step.key} className={`plannerStepRail__item plannerStepRail__item--${step.state}`}>
            <span>{step.label}</span>
            <strong>{step.state === "done" ? "Ready" : step.state === "active" ? "Active" : "Pending"}</strong>
          </div>
        ))}
      </div>

      <div className="plannerStageGrid">
        <div className="plannerStageMain">
          <MiniMapPreview
            stops={stops}
            vehicles={vehicles}
            selectedStops={selectedMapStops}
            center={defaultCenter}
            onOpenMap={() => selectedMapStops[0] ? onViewMapFromPlan({ from_stop: { id: selectedMapStops[0].stop_id, name: selectedMapStops[0].stop_name, lat: selectedMapStops[0].lat, lon: selectedMapStops[0].lon } }) : null}
            title="Route context"
            subtitle={selectedFrom && selectedTo ? `${selectedFrom.stop_name} → ${selectedTo.stop_name}` : "Search a place, stop, area, city, village, or tap the map"}
          />

          <Card className="plannerCardPhase2">
            <div className="plannerPhase2Header">
              <div>
                <div className="quickPlannerSheet__eyebrow">Step 1</div>
                <div className="quickPlannerSheet__title">Choose origin and destination</div>
                <div className="muted">Type stops, cities, villages, or Limassol areas. Map pins snap to the nearest stop, and short trips now stay on foot.</div>
              </div>
              <div className="plannerActionBar">
                <button className="chip" type="button" onClick={onUseNearestFrom}>Use my location</button>
                <button className="chip" type="button" onClick={() => clearPlannerField("from")} disabled={!fromStop && !fromQuery}>Clear origin</button>
                <button className="chip" type="button" onClick={() => clearPlannerField("to")} disabled={!toStop && !toQuery}>Clear destination</button>
              </div>
            </div>

            <div className="plannerStopStack">
              <div className="plannerFieldBlock plannerFieldBlock--large">
                <button className="plannerFieldChip" type="button" onClick={() => openPlannerField("from")}>
                  <span className="plannerFieldChip__label">From</span>
                  <strong>{selectedFrom?.stop_name || fromQuery || "Tap to choose origin"}</strong>
                  <em>{selectedFrom ? "Selected stop" : "Search a stop, place, or use your location"}</em>
                </button>
                <input
                  ref={fromInputRef}
                  className="input plannerInput plannerInput--touch"
                  placeholder="Example: Limassol, Molos, Germasogeia, my stop"
                  value={fromQuery}
                  onFocus={() => setActiveField("from")}
                  onChange={(e) => { setFromQuery(e.target.value); setFromStop(""); setActiveField("from"); }}
                />
                {activeField === "from" ? (
                  <div className="plannerSuggestions floatingSuggestions">
                    {renderSuggestionGroup("Recent", groupedFromSuggestions.recent, fromQuery, "No recent origin stops yet.")}
                    {renderSuggestionGroup("Stops", groupedFromSuggestions.stops, fromQuery, fromQuery ? "No matching stops." : "Start typing a stop name or route code.")}
                    {renderSuggestionGroup("Places", groupedFromSuggestions.places, fromQuery, fromQuery ? "No matching places." : "Search a city, area, or village.")}
                  </div>
                ) : null}
              </div>

              <button className="plannerSwapButton plannerSwapButton--phase2" type="button" onClick={onSwapStops} disabled={!fromStop || !toStop}>⇅</button>

              <div className="plannerFieldBlock plannerFieldBlock--large">
                <button className="plannerFieldChip" type="button" onClick={() => openPlannerField("to")}>
                  <span className="plannerFieldChip__label">To</span>
                  <strong>{selectedTo?.stop_name || toQuery || "Tap to choose destination"}</strong>
                  <em>{selectedTo ? "Selected stop" : "Search a stop or place"}</em>
                </button>
                <input
                  ref={toInputRef}
                  className="input plannerInput plannerInput--touch"
                  placeholder="Example: Pafos, Marina, Kanika, hospital, stop name"
                  value={toQuery}
                  onFocus={() => setActiveField("to")}
                  onChange={(e) => { setToQuery(e.target.value); setToStop(""); setActiveField("to"); }}
                />
                {activeField === "to" ? (
                  <div className="plannerSuggestions floatingSuggestions">
                    {renderSuggestionGroup("Recent", groupedToSuggestions.recent, toQuery, "No recent destination stops yet.")}
                    {renderSuggestionGroup("Stops", groupedToSuggestions.stops, toQuery, toQuery ? "No matching stops." : "Start typing a stop name or route code.")}
                    {renderSuggestionGroup("Places", groupedToSuggestions.places, toQuery, toQuery ? "No matching places." : "Search a city, area, or village.")}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="plannerPinControls">
              <button className={`chip ${activeField === "from" ? "activeChip" : ""}`} type="button" onClick={() => setActiveField("from")}>Place origin pin</button>
              <button className={`chip ${activeField === "to" ? "activeChip" : ""}`} type="button" onClick={() => setActiveField("to")}>Place destination pin</button>
              <button className="chip" type="button" onClick={onSwapStops} disabled={!fromStop || !toStop}>Swap</button>
            </div>
            <PlannerPinMap stops={plannerStops} center={defaultCenter} activeField={activeField} fromPin={fromPin} toPin={toPin} onPick={handlePinPick} />

            {recentOriginStops.length ? (
              <div className="plannerRecentBlock phase2RecentBlock">
                <div className="label">Recent stops</div>
                <div className="plannerRecentRow">
                  {recentOriginStops.map((stop) => (
                    <button key={stop.stop_id} className="chip" type="button" onClick={() => selectSuggestion({ stop, label: stop.stop_name, subtitle: stop.stop_id }, "from")}>{stop.stop_name}</button>
                  ))}
                </div>
              </div>
            ) : null}
          </Card>
        </div>

        <div className="plannerStageSide">
          <Card className="plannerCardPhase2 plannerControlsCard">
              <div className="quickPlannerSheet__eyebrow">Step 2</div>
              <div className="quickPlannerSheet__title">Next bus and preferences</div>
              {accessibilityMode ? <div className="accessibilityNotice">Accessibility mode is active: prefer larger targets, clearer warnings, fewer rushed transfers, and extra walking margin.</div> : null}
              {wetWeatherMode ? <div className="weatherNotice">Rain-safe mode is active. The planner is preferring shorter exposed walks.</div> : null}

            <div className="segmentedControl">
              <button className={timeMode === "nextBus" ? "active" : ""} type="button" onClick={() => setTimeMode("nextBus")}>Next Bus</button>
              <button className={timeMode === "arriveBy" ? "active" : ""} type="button" onClick={() => setTimeMode("arriveBy")}>Arrive by</button>
            </div>

            {timeMode === "arriveBy" ? (
              <div className="plannerFieldBlock">
                <div className="plannerFieldHeader">
                  <div><div className="label">Arrive by</div><div className="muted">Searches backward from the destination and can combine city, intercity, and walking links.</div></div>
                  <span className="plannerFieldMeta">{formatPlannerDateTime(arrivalBy)}</span>
                </div>
                <input className="input" type="datetime-local" value={arrivalBy} onChange={(e) => setArrivalBy(e.target.value)} />
              </div>
            ) : (
              <div className="plannerInfoBanner">Next Bus is the default. If the first line is unavailable, the planner widens to the next available bus and can combine multiple buses, including intercity links.</div>
            )}

            <details className="plannerAdvancedPanel">
              <summary className="plannerAdvancedPanel__summary">
                <span>
                  <strong>More options</strong>
                  <em>Route preference, walking links, and live trip context</em>
                </span>
                <i>+</i>
              </summary>
              <div className="plannerAdvancedPanel__body">
                <div className="routePreferenceGrid" aria-label="Route preference">
                  {[
                    ["fastest", "Fastest", "Best total time"],
                    ["fewest_transfers", "Least changes", "Less panic"],
                    ["least_walking", "Least walking", "Comfort first"],
                    ["one_bus", "One bus only", "Save ticket / walk more"],
                    ["multiple_buses", "Multiple buses", "Accept changes"],
                  ].map(([value, label, hint]) => (
                    <button key={value} type="button" className={`preferenceCard ${journeyPreference === value ? "active" : ""}`} onClick={() => setJourneyPreference(value)}>
                      <strong>{label}</strong><span>{hint}</span>
                    </button>
                  ))}
                </div>

                <div className="plannerCompactDock">
                  <div className="plannerQuickChips">
                    <button className={`chip ${journeyPreference === "one_bus" ? "active" : ""}`} type="button" onClick={toggleOneBusQuickFilter}>
                      One-bus only
                    </button>
                    <button className={`chip ${rainSafeMode ? "active" : ""}`} type="button" onClick={() => setRainSafeMode((v) => !v)}>
                      Rain-safe route
                    </button>
                    <button className={`chip ${rescueMode ? "active" : ""}`} type="button" onClick={toggleRescueMode}>
                      Miss-the-bus rescue
                    </button>
                  </div>

                  <label className="toggleRow toggleRow--compact">
                    <span><strong>Allow walking links</strong><em>Needed for nearest-stop pins, transfers, and one-bus-plus-walk choices.</em></span>
                    <input type="checkbox" checked={includeWalking} onChange={(e) => setIncludeWalking(e.target.checked)} />
                  </label>

                  <div className="plannerTuningGrid">
                    <div className="plannerFieldBlock plannerFieldBlock--compact">
                      <div className="plannerFieldHeader">
                        <div><div className="label">Max walking distance</div><div className="muted">Stops farther than this are skipped.</div></div>
                        <span className="plannerFieldMeta">{formatMeters(maxWalkDistanceM)}</span>
                      </div>
                      <input
                        className="input"
                        type="range"
                        min="100"
                        max="500"
                        step="25"
                        value={maxWalkDistanceM}
                        onChange={(e) => setMaxWalkDistanceM(Number(e.target.value) || 500)}
                      />
                      <div className="plannerRangeLabels">
                        <span>100 m</span>
                        <span>250 m</span>
                        <span>500 m</span>
                      </div>
                    </div>

                    <div className="plannerFieldBlock plannerFieldBlock--compact">
                      <div className="plannerFieldHeader">
                        <div><div className="label">Walk vs wait</div><div className="muted">Left = wait less, right = walk less.</div></div>
                        <span className="plannerFieldMeta">{normalizedWalkWaitBias <= 33 ? "Wait less" : normalizedWalkWaitBias >= 67 ? "Walk less" : "Balanced"}</span>
                      </div>
                      <input
                        className="input"
                        type="range"
                        min="0"
                        max="100"
                        step="5"
                        value={walkWaitBias}
                        onChange={(e) => setWalkWaitBias(Number(e.target.value) || 50)}
                      />
                      <div className="plannerRangeLabels">
                        <span>Wait less</span>
                        <span>Balanced</span>
                        <span>Walk less</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="plannerConditionsGrid">
                  <div><span>Weather</span><strong>{weatherSummary ? `${Math.round(weatherSummary.temperature)}°C` : "—"}</strong><em>{weatherSummary ? `${weatherSummary.label} • ${Math.round(weatherSummary.humidity)}% humidity` : weatherError || "Select stop"}</em></div>
                  <div><span>Walking</span><strong>{walkStats.walkingMinutes ?? "—"} min</strong><em>{walkStats.distanceMeters ? formatMeters(walkStats.distanceMeters) : "after plan"}</em></div>
                  <div><span>Uphill</span><strong>{walkStats.uphillPercent}</strong><em>{walkStats.gradientLabel}</em></div>
                  <div><span>Your speed</span><strong>{walkingSpeedMpm} m/min</strong><em>adjust in Settings</em></div>
                </div>
              </div>
            </details>

            {plannerMissing.length ? <div className="plannerInlineHint">Select {plannerMissing.join(" and ")} to unlock planning.</div> : null}
            {error ? <div className="err">{error}</div> : null}
            {journeyPreference === "one_bus" && plan && !itineraries.length ? <div className="warningBanner">No one-bus option was found for this request. Switch to multiple buses or allow walking.</div> : null}
            {wetWeatherMode ? <div className="plannerInlineHint">Rain-safe mode is steering the planner toward shorter exposed walks and covered transfers where possible.</div> : null}

            <div className="plannerRecoveryBar">
              <button className="chip" type="button" onClick={retryWithNextBus}>Try next departure</button>
              <button className="chip" type="button" onClick={retryWithWalking}>{includeWalking ? "Walking allowed" : "Allow walking"}</button>
              <button className="chip" type="button" onClick={onUseNearestFrom}>Try nearby stop</button>
              <button className="chip" type="button" onClick={toggleRescueMode}>{rescueMode ? "Hide rescue" : "Miss-the-bus rescue"}</button>
            </div>

            <button className="btn plannerSubmit" onClick={handlePlanSubmit} disabled={!fromStop || !toStop || loadingPlan}>
              {loadingPlan ? "Planning Trip…" : "Plan Trip"}
            </button>
          </Card>
        </div>
      </div>

      <div style={{ height: 12 }} />

      <Card className="tripResultCardPhase2">
        <div className="plannerResultsHeader">
          <div><div className="quickPlannerSheet__eyebrow">Step 3</div><div className="quickPlannerSheet__title">Trip results</div><div className="muted">Compare the first live option, the fastest option, and the least-walking option.</div></div>
          {planSummary ? <span className="plannerSelectionTag">{itineraries.length} option{itineraries.length === 1 ? "" : "s"}</span> : null}
        </div>
        <hr className="sep" />

        {rescueMode && compareOptions.length ? (
          <div className="missedRecoveryCard missedRecoveryCard--tight">
            <div>
              <strong>Miss-the-bus rescue</strong>
              <p>These are the next two realistic fallback options, sorted by the current walk/wait preference.</p>
            </div>
            <div className="stack">
              {compareOptions.slice(0, 2).map((option) => (
                <div key={`rescue:${option.id}`} className="plannerCompareCard">
                  <div className="plannerCompareCard__rank">#{option.rank}</div>
                  <strong>{option.title}</strong>
                  <span>{option.kindLabel}</span>
                  <span>{option.route}</span>
                  <div className="plannerCompareMetrics">
                    <span>{option.duration} min</span>
                    <span>{option.transfers} transfer{option.transfers === 1 ? "" : "s"}</span>
                    <span>{option.walking} min walk</span>
                    {option.walkingDistance ? <span>{formatMeters(option.walkingDistance)}</span> : null}
                  </div>
                  <div className="plannerStepActions">
                    <button className="chip" type="button" onClick={() => onStartJourney?.(option.itinerary)}>Use this option</button>
                    <button className="chip" type="button" disabled={!option.itinerary?.legs?.[0]} onClick={() => onOpenRouteFromPlan?.(option.itinerary.legs[0])}>Open route</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {compareOptions.length ? (
          <div className="plannerCompareRail" aria-label="Compare routes">
            {compareOptions.map((option) => (
              <article key={option.id} className="plannerCompareCard">
                <div className="plannerCompareCard__rank">#{option.rank}</div>
                <strong>{option.title}</strong>
                <span>{option.kindLabel}</span>
                <span>{option.route}</span>
                <div className={`plannerCompareCard__tone plannerCompareCard__tone--${option.tone}`}>{option.confidence}</div>
                <div className="plannerCompareMetrics">
                  <span>{option.duration} min</span>
                  <span>{option.transfers} transfer{option.transfers === 1 ? "" : "s"}</span>
                  <span>{option.walking} min walk</span>
                  {option.walkingDistance ? <span>{formatMeters(option.walkingDistance)}</span> : null}
                  <span>{option.arrival}</span>
                </div>
              </article>
            ))}
          </div>
        ) : null}

        {walkOnlyResult ? (
          <div className="walkOnlyResultCard">
            <div className="plannerOverviewCard__eyebrow">Walk instead</div>
            <div className="plannerOverviewCard__title">{walkOnlyResult.startName} → {walkOnlyResult.endName}</div>
            <div className="muted">This trip is shorter than 250 m, so the planner will not recommend a bus.</div>
            <div className="plannerSnapshotGrid">
              <div><span>Walking</span><strong>{walkOnlyResult.walkingMinutes || 1} min</strong></div>
              <div><span>Distance</span><strong>{walkStats.distanceMeters ? formatMeters(walkStats.distanceMeters) : "—"}</strong></div>
              <div><span>Transfers</span><strong>0</strong></div>
              <div><span>Mode</span><strong>Walk</strong></div>
            </div>
            <div className="plannerStepActions">
              <button className="chip" type="button" onClick={onPanic}>Use location instead</button>
              <button className="chip" type="button" onClick={onSwapStops}>Swap stops</button>
              <button className="chip" type="button" onClick={onUseNearestFrom}>Use nearby stop</button>
            </div>
          </div>
        ) : planSummary ? (
          <div className="plannerSnapshotCard">
            <div className="plannerSnapshotCard__main">
              <div>
                <div className="plannerSnapshotCard__eyebrow">Best result</div>
                <div className="plannerSnapshotCard__title">{planSummary.startName} → {planSummary.endName}</div>
                <div className="muted">{planSummary.firstRoute}</div>
              </div>
              <div className="plannerSnapshotCard__eta">
                <strong>{planSummary.totalMinutes}</strong>
                <span>min</span>
              </div>
            </div>
            <div className="plannerSnapshotGrid">
              <div><span>Depart</span><strong>{planSummary.departureLabel || "—"}</strong></div>
              <div><span>Arrive</span><strong>{planSummary.arrivalLabel || "—"}</strong></div>
              <div><span>Transfers</span><strong>{planSummary.transferCount}</strong></div>
              <div><span>Walking</span><strong>{walkStats.walkingMinutes ?? "—"} min</strong></div>
            </div>
          </div>
        ) : null}

        {plan?.warnings?.length ? (
          <div className="warningStack">
            {plan.warnings.map((warning, idx) => <div key={idx} className="warningBanner">⚠️ {warning}</div>)}
          </div>
        ) : null}

        {!error && !plan && (
          <div className="emptyResultState"><div className="emptyResultState__icon">🧭</div><div><div className="h2">No itinerary yet</div><div className="muted">Choose origin and destination, then press Plan Trip.</div></div></div>
        )}

        {walkOnlyResult ? null : planSummary ? (
          <div className="stack">
            {itineraries.map((itinerary, itineraryIdx) => {
              const firstLeg = itinerary.legs?.[0];
              const lastLeg = itinerary.legs?.[itinerary.legs.length - 1];
              if (!firstLeg || !lastLeg) return null;
              const confidence = calculateRouteConfidence(itinerary, vehicles);
              const missedRisk = detectMissedBusRisk(itinerary, walkingSpeedMpm);
              const explanationLines = buildRouteExplanation(itinerary, journeyPreference, confidence);
              const recoverMissed = () => {
                const recoveryArrival = toDatetimeLocalValue(new Date(Date.now() + 4 * 60 * 60 * 1000));
                setArrivalBy(recoveryArrival);
                runPlan(recoveryArrival, includeWalking, journeyPreference);
              };
              return (
                <div key={`${itinerary.kind}-${itineraryIdx}`} className="stack plannerItineraryBlock">
                  <div className="plannerOverviewCard plannerOverviewCard--phase2">
                    <div className="plannerOverviewCard__top">
                      <div>
                        <div className="plannerOverviewCard__eyebrow">{itineraryIdx === 0 ? "Best match" : `Alternative ${itineraryIdx + 1}`}</div>
                        <div className="plannerOverviewCard__title">{firstLeg.from_stop?.name || firstLeg.from_stop?.id} → {lastLeg.to_stop?.name || lastLeg.to_stop?.id}</div>
                        {itinerary.summary ? <div className="muted">{itinerary.summary}</div> : null}
                      </div>
                      <div className="durationBadgeLarge"><strong>{itinerary.total_travel_minutes ?? 0}</strong><span>min</span></div>
                    </div>

                    <div className="plannerRouteMetaRow">
                      <span>{formatPlannerDateTime(firstLeg.departure_time) || "—"} depart</span>
                      <span>{formatPlannerDateTime(lastLeg.arrival_time) || "—"} arrive</span>
                      <span>{itinerary.transfer_count ?? Math.max(0, itinerary.legs.length - 1)} transfer{(itinerary.transfer_count ?? Math.max(0, itinerary.legs.length - 1)) === 1 ? "" : "s"}</span>
                      <span>{itinerary.walking_minutes ?? 0} min walk</span>
                      {itinerary.walking_distance_m ? <span>{formatMeters(itinerary.walking_distance_m)}</span> : null}
                    </div>

                    <div className="plannerMetricsGrid plannerMetricsGrid--phase2">
                      <div className="plannerMetric"><div className="plannerMetric__label">Departure</div><div className="plannerMetric__value">{formatPlannerDateTime(firstLeg.departure_time) || "—"}</div></div>
                      <div className="plannerMetric"><div className="plannerMetric__label">Arrival</div><div className="plannerMetric__value">{formatPlannerDateTime(lastLeg.arrival_time) || "—"}</div></div>
                      <div className="plannerMetric"><div className="plannerMetric__label">Transfers</div><div className="plannerMetric__value">{itinerary.transfer_count ?? Math.max(0, itinerary.legs.length - 1)}</div></div>
                      <div className="plannerMetric"><div className="plannerMetric__label">Walking</div><div className="plannerMetric__value">{itinerary.walking_minutes ?? 0} min</div></div>
                      {itinerary.walking_distance_m ? <div className="plannerMetric"><div className="plannerMetric__label">Walk distance</div><div className="plannerMetric__value">{formatMeters(itinerary.walking_distance_m)}</div></div> : null}
                      <div className={`plannerMetric confidenceMetric confidenceMetric--${confidence.tone}`}><div className="plannerMetric__label">Confidence</div><div className="plannerMetric__value">{confidence.label}</div></div>
                    </div>
                    <JourneyConfidenceStrip confidence={confidence} />
                    <DisruptionBanner confidence={confidence} vehicles={vehicles} trafficAdvice={trafficAdvice} />
                    {itineraryIdx === 0 ? <TrafficAdvisoryPanel advice={trafficAdvice} loading={trafficLoading} /> : null}
                    <div className="plannerStepActions">
                      <button className="btn btnSmall" type="button" onClick={() => onStartJourney?.(itinerary)}>Start Journey</button>
                      <button className="chip" type="button" onClick={() => onSharePlan(plan)}>Send route</button>
                      <button className="chip" type="button" onClick={() => onShareFollow?.({ plan })}>Share follow</button>
                      <button className="chip panicChip" type="button" onClick={onPanic}>Don’t let me miss it</button>
                      <button className="chip" type="button" onClick={retryWithNextBus}>Try later departure</button>
                    </div>
                  </div>

                  {missedRisk ? (
                    <div className={`missedRecoveryCard missedRecoveryCard--${missedRisk.status}`}>
                      <div>
                        <strong>{missedRisk.status === "missed" ? "Missed bus recovery" : "Tight connection warning"}</strong>
                        <p>{missedRisk.message}</p>
                      </div>
                      <div className="missedRecoveryActions">
                        <button className="btn btnSmall" type="button" onClick={recoverMissed}>Find next option</button>
                        <button className="chip" type="button" onClick={retryWithWalking}>Allow more walking</button>
                      </div>
                    </div>
                  ) : null}

                  <details className="routeExplainBox">
                    <summary>Why this route?</summary>
                    <ul>{explanationLines.map((line, idx) => <li key={idx}>{line}</li>)}</ul>
                  </details>

                  <PlannerRouteMap itinerary={itinerary} city={city} cities={cities} fromPin={fromPin} toPin={toPin} defaultCenter={defaultCenter} />

                  <div className="plannerTimelinePhase2">
                    {(itinerary.legs || []).map((leg, idx) => (
                      <div key={idx} className="timelineLeg">
                        <div className="timelineRail"><span>{idx + 1}</span></div>
                        <div className="plannerStepCard timelineStepCard">
                          <div className="plannerStepCard__top">
                            <div className="nearestDeparture__route">
                              <Pill>{leg.route_name || leg.route_id || "BUS"}</Pill>
                              <div><div className="h3">{readableLegRouteName(leg) || `Leg ${idx + 1}`}</div><div className="muted">{formatPlannerDateTime(leg.departure_time)} → {formatPlannerDateTime(leg.arrival_time)}</div></div>
                            </div>
                            <span className="plannerSelectionTag">{leg.route_id}</span>
                          </div>
                          <div className="plannerStepRoute">
                            <div className="plannerStepPlace"><div className="plannerStepPlace__label">Board</div><div className="plannerStepPlace__name">{leg.from_stop?.name || leg.from_stop?.id}</div></div>
                            <div className="plannerStepArrow">→</div>
                            <div className="plannerStepPlace"><div className="plannerStepPlace__label">Get off</div><div className="plannerStepPlace__name">{leg.to_stop?.name || leg.to_stop?.id}</div></div>
                          </div>
                          {leg.notes ? <div className="muted">{leg.notes}</div> : null}
                          <div className="plannerStepActions">
                            <button className="chip" type="button" onClick={() => onOpenRouteFromPlan(leg)}>Open route</button>
                            <button className="chip" type="button" onClick={() => onViewMapFromPlan(leg)}>View on map</button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : plan ? <pre className="mono">{JSON.stringify(plan, null, 2)}</pre> : null}
      </Card>
    </div>
  );
}

function FitRouteBounds({ points }) {
  const map = useMap();

  useEffect(() => {
    const valid = (points || [])
      .map((p) => [Number(p.lat), Number(p.lon)])
      .filter(([lat, lon]) => Number.isFinite(lat) && Number.isFinite(lon));
    if (!valid.length) return;
    if (valid.length === 1) {
      map.flyTo(valid[0], 15, { duration: 0.55 });
      return;
    }
    try {
      map.fitBounds(valid, { padding: [26, 26], maxZoom: 15, animate: true, duration: 0.55 });
    } catch {}
  }, [map, points]);

  return null;
}


function PlannerPinClickHandler({ stops, activeField, onPick }) {
  useMapEvents({
    click(event) {
      if (!activeField || !onPick) return;
      const { lat, lng } = event.latlng;
      const nearest = nearestStopToPoint(stops, lat, lng);
      onPick({ lat, lon: lng, nearest });
    },
  });
  return null;
}

function PlannerPinMap({ stops = [], center = [34.707, 33.022], activeField, fromPin, toPin, onPick }) {
  const selectedStops = [fromPin?.nearest, toPin?.nearest].filter(Boolean);
  const fitPoints = selectedStops.map((s) => ({ lat: s.lat, lon: s.lon }));
  return (
    <div className="plannerPinMap">
      <MapContainer
        center={center}
        zoom={12}
        minZoom={9}
        maxZoom={18}
        scrollWheelZoom={true}
        style={{ height: "100%", width: "100%" }}
      >
        <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <PlannerPinClickHandler stops={stops} activeField={activeField} onPick={onPick} />
        {fitPoints.length ? <FitRouteBounds points={fitPoints} /> : null}
        {selectedStops.map((s, idx) => (
          <CircleMarker
            key={`pin:${s.stop_id}:${idx}`}
            center={[s.lat, s.lon]}
            radius={idx === 0 ? 8 : 7}
            pathOptions={{
              color: idx === 0 ? "#EF4444" : "#1E56DB",
              weight: 3,
              fillColor: idx === 0 ? "#EF4444" : "#1E56DB",
              fillOpacity: 0.48,
            }}
          >
            <Popup>
              <b>{idx === 0 ? "From" : "To"}: {s.stop_name}</b>
              <div className="muted">Nearest stop from your pin • {formatMeters(s.distance_m)}</div>
            </Popup>
          </CircleMarker>
        ))}
      </MapContainer>
      <div className="plannerPinMapHint">Tap the map to set {activeField === "to" ? "destination" : "origin"}. The app snaps to the nearest bus stop and adds walking time.</div>
    </div>
  );
}

function PlannerRouteMap({ itinerary, city, cities = [], fromPin = null, toPin = null, defaultCenter = [34.707, 33.022] }) {
  const [routeShapes, setRouteShapes] = useState({});
  const [walkingPaths, setWalkingPaths] = useState([]);
  const [originWalkPath, setOriginWalkPath] = useState([]);
  const [destinationWalkPath, setDestinationWalkPath] = useState([]);

  useEffect(() => {
    let cancelled = false;
    const legs = itinerary?.legs || [];
    if (!legs.length) {
      setRouteShapes({});
      setWalkingPaths([]);
      setOriginWalkPath([]);
      setDestinationWalkPath([]);
      return () => {};
    }

    async function loadGeometry() {
      const uniqueCities = Array.from(new Set([city, ...CITY_RAIL_ORDER.filter((entry) => entry !== city), ...(cities || []).map((entry) => String(entry?.id || "").toLowerCase()).filter(Boolean)]));
      const nextRouteShapes = {};
      for (const leg of legs) {
        if (!leg?.route_id || nextRouteShapes[leg.route_id]) continue;
        for (const candidateCity of uniqueCities) {
          try {
            const payload = await fetchJSON(`${API_BASE}/${encodeURIComponent(candidateCity)}/route-stops?route_id=${encodeURIComponent(leg.route_id)}`);
            const shape = normalizePolylinePoints(payload?.shape_points);
            if (shape.length) {
              nextRouteShapes[leg.route_id] = shape;
              break;
            }
          } catch {
            continue;
          }
        }
      }

      const nextOriginWalk = [];
      const nextDestinationWalk = [];
      const firstLeg = legs[0];
      const lastLeg = legs[legs.length - 1];
      const originStart = fromPin && Number.isFinite(Number(fromPin.lat)) && Number.isFinite(Number(fromPin.lon))
        ? { lat: Number(fromPin.lat), lon: Number(fromPin.lon) }
        : null;
      const destinationEnd = toPin && Number.isFinite(Number(toPin.lat)) && Number.isFinite(Number(toPin.lon))
        ? { lat: Number(toPin.lat), lon: Number(toPin.lon) }
        : null;
      const originStop = normalizeStopPoint(firstLeg?.from_stop);
      const destinationStop = normalizeStopPoint(lastLeg?.to_stop);

      if (originStart && originStop) {
        try {
          const params = new URLSearchParams({
            mode: "walk",
            from_lat: String(originStart.lat),
            from_lon: String(originStart.lon),
            to_lat: String(originStop.lat),
            to_lon: String(originStop.lon),
          });
          const payload = await fetchJSON(`${API_BASE}/navigation/path?${params.toString()}`);
          nextOriginWalk.push(...normalizePolylinePoints(payload?.points));
        } catch {
          nextOriginWalk.push(originStart, originStop);
        }
      }

      if (destinationStop && destinationEnd) {
        try {
          const params = new URLSearchParams({
            mode: "walk",
            from_lat: String(destinationStop.lat),
            from_lon: String(destinationStop.lon),
            to_lat: String(destinationEnd.lat),
            to_lon: String(destinationEnd.lon),
          });
          const payload = await fetchJSON(`${API_BASE}/navigation/path?${params.toString()}`);
          nextDestinationWalk.push(...normalizePolylinePoints(payload?.points));
        } catch {
          nextDestinationWalk.push(destinationStop, destinationEnd);
        }
      }

      const nextWalkingPaths = [];
      for (let i = 0; i < legs.length - 1; i++) {
        const fromStop = normalizeStopPoint(legs[i]?.to_stop);
        const toStop = normalizeStopPoint(legs[i + 1]?.from_stop);
        if (!fromStop || !toStop || fromStop.stop_id === toStop.stop_id) {
          nextWalkingPaths.push([]);
          continue;
        }
        try {
          const params = new URLSearchParams({
            mode: "walk",
            from_lat: String(fromStop.lat),
            from_lon: String(fromStop.lon),
            to_lat: String(toStop.lat),
            to_lon: String(toStop.lon),
          });
          const payload = await fetchJSON(`${API_BASE}/navigation/path?${params.toString()}`);
          nextWalkingPaths.push(normalizePolylinePoints(payload?.points));
        } catch {
          nextWalkingPaths.push([]);
        }
      }

      if (!cancelled) {
        setRouteShapes(nextRouteShapes);
        setWalkingPaths(nextWalkingPaths);
        setOriginWalkPath(nextOriginWalk);
        setDestinationWalkPath(nextDestinationWalk);
      }
    }

    loadGeometry();
    return () => { cancelled = true; };
  }, [itinerary, city, cities, fromPin, toPin]);

  const lines = useMemo(
    () => buildPlannerPolyline(itinerary, routeShapes, walkingPaths, originWalkPath, destinationWalkPath),
    [itinerary, routeShapes, walkingPaths, originWalkPath, destinationWalkPath]
  );
  const firstPoint = lines.points[0];
  const center = firstPoint ? [firstPoint.lat, firstPoint.lon] : defaultCenter;
  if (!itinerary?.legs?.length) return null;
  return (
    <div className="plannerResultMap">
      <MapContainer
        center={center}
        zoom={13}
        minZoom={9}
        maxZoom={18}
        zoomControl={false}
        attributionControl={false}
        dragging={true}
        scrollWheelZoom={false}
        style={{ height: "100%", width: "100%" }}
      >
        <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <FitRouteBounds points={lines.points} />
        {lines.busLines.map((positions, idx) => (
          <Polyline key={`bus:${idx}`} positions={positions} pathOptions={{ color: "#1E56DB", weight: 6, opacity: 0.84 }} />
        ))}
        {lines.walkLines.map((positions, idx) => (
          <Polyline key={`walk:${idx}`} positions={positions} pathOptions={{ color: "#EF4444", weight: 4, opacity: 0.82, dashArray: "8 8" }} />
        ))}
        {lines.points.map((p, idx) => (
          <CircleMarker key={`plan-point:${p.stop_id}:${idx}`} center={[p.lat, p.lon]} radius={idx === 0 || idx === lines.points.length - 1 ? 7 : 4} pathOptions={{ color: "#111827", weight: 2, fillColor: "#FFFFFF", fillOpacity: 0.95 }}>
            <Popup><b>{p.stop_name}</b><div className="muted">{p.stop_id}</div></Popup>
          </CircleMarker>
        ))}
      </MapContainer>
      <div className="plannerResultMapLegend"><span className="legendLine legendLineBus" /> Bus <span className="legendLine legendLineWalk" /> Walking</div>
    </div>
  );
}

function RoutePathPreview({ routeStops = [], shapePoints = [], color = "#1E56DB", routeLabel = "Route", onOpenMap }) {
  const stopPoints = useMemo(() => {
    return (routeStops || [])
      .map((s) => ({
        ...s,
        lat: Number(s.stop_lat ?? s.lat),
        lon: Number(s.stop_lon ?? s.lon),
        stop_name: s.stop_name || s.name || s.stop_id || "Stop",
        stop_id: s.stop_id || s.id,
      }))
      .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon));
  }, [routeStops, shapePoints]);
  const shapeLine = useMemo(() => {
    const preferred = normalizePolylinePoints(shapePoints);
    if (preferred.length) return preferred;
    return stopPoints;
  }, [shapePoints, stopPoints]);

  if (!shapeLine.length) {
    return (
      <div className="routePathPreview routePathPreview--empty">
        <div className="routePathEmptyIcon">🗺️</div>
        <div>
          <div className="h2">Route map unavailable</div>
          <div className="muted">The backend did not return coordinates for this route pattern.</div>
        </div>
      </div>
    );
  }

  const center = [shapeLine[0].lat, shapeLine[0].lon];
  const positions = shapeLine.map((p) => [p.lat, p.lon]);

  return (
    <div className="routePathPreview">
      <MapContainer
        center={center}
        zoom={13}
        minZoom={9}
        maxZoom={18}
        zoomControl={false}
        attributionControl={false}
        dragging={true}
        scrollWheelZoom={false}
        doubleClickZoom={false}
        style={{ height: "100%", width: "100%" }}
      >
        <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <FitRouteBounds points={shapeLine} />
        {positions.length > 1 ? <Polyline positions={positions} pathOptions={{ color, weight: 5, opacity: 0.82 }} /> : null}
        {stopPoints.map((s, idx) => {
          const isTerminal = idx === 0 || idx === stopPoints.length - 1;
          return (
            <CircleMarker
              key={`${s.stop_id}:${idx}`}
              center={[s.lat, s.lon]}
              radius={isTerminal ? 7 : 4}
              pathOptions={{
                color: isTerminal ? "#FF8A00" : color,
                weight: isTerminal ? 3 : 2,
                opacity: 0.95,
                fillColor: isTerminal ? "#FF8A00" : color,
                fillOpacity: isTerminal ? 0.72 : 0.36,
              }}
            >
              <Popup>
                <b>{s.stop_name}</b>
            <div className="muted">Stop {s.stop_sequence || idx + 1} • {s.stop_id}</div>
            </Popup>
          </CircleMarker>
        );
      })}
      </MapContainer>
      <div className="routePathPreview__overlay">
        <div>
          <div className="routePathPreview__label">Pattern preview</div>
          <div className="routePathPreview__title">{routeLabel}</div>
          <div className="routePathPreview__meta">{stopPoints.length} mapped stops</div>
        </div>
        <button className="routePathPreview__button" type="button" onClick={onOpenMap}>Live map</button>
      </div>
    </div>
  );
}

function GetOffSoonPanel({ routeStops = [], routeName = "Route" }) {
  const stops = useMemo(() => (routeStops || []).map((s, idx) => ({
    id: s.stop_id || s.id || `stop-${idx}`,
    name: s.stop_name || s.name || s.stop_id || s.id || `Stop ${idx + 1}`,
    sequence: Number(s.stop_sequence || idx + 1),
    rawIndex: idx,
  })), [routeStops]);
  const [currentStopId, setCurrentStopId] = useState("");
  const [destinationStopId, setDestinationStopId] = useState("");

  useEffect(() => {
    if (!stops.length) {
      setCurrentStopId("");
      setDestinationStopId("");
      return;
    }
    setCurrentStopId((prev) => stops.some((s) => s.id === prev) ? prev : stops[0].id);
    setDestinationStopId((prev) => stops.some((s) => s.id === prev) ? prev : stops[stops.length - 1].id);
  }, [stops]);

  if (!stops.length) {
    return (
      <Card className="getOffSoonPanel">
        <div className="routeSectionHeader">
          <div>
            <div className="h2">Get off soon</div>
            <div className="muted">Stop guidance needs a loaded stop sequence for this route.</div>
          </div>
        </div>
      </Card>
    );
  }

  const currentIndex = Math.max(0, stops.findIndex((s) => s.id === currentStopId));
  const destinationIndex = Math.max(0, stops.findIndex((s) => s.id === destinationStopId));
  const remainingStops = destinationIndex - currentIndex;
  const destination = stops[destinationIndex];
  const current = stops[currentIndex];
  const modeText = remainingStops <= 0
    ? "You are at or past the selected destination. Re-check the route direction."
    : remainingStops === 1
      ? "Get ready now. Press the stop button for the next stop."
      : remainingStops <= 3
        ? `Get ready. ${remainingStops} stops left before ${destination?.name}.`
        : `Stay on the bus. ${remainingStops} stops left before ${destination?.name}.`;

  return (
    <Card className="getOffSoonPanel">
      <div className="routeSectionHeader">
        <div>
          <div className="h2">Get off soon</div>
          <div className="muted">Optional ride guidance for {routeName}. Use it after boarding.</div>
        </div>
        <span className={`getOffStopsBadge ${remainingStops <= 1 ? "urgent" : remainingStops <= 3 ? "soon" : ""}`}>{remainingStops > 0 ? `${remainingStops} stops` : "check"}</span>
      </div>
      <div className="getOffSoonControls">
        <label className="reportControl">
          <span>Current / nearest stop</span>
          <select className="select" value={currentStopId} onChange={(event) => setCurrentStopId(event.target.value)}>
            {stops.map((s) => <option key={`current:${s.id}`} value={s.id}>{s.sequence}. {s.name}</option>)}
          </select>
        </label>
        <label className="reportControl">
          <span>Destination stop</span>
          <select className="select" value={destinationStopId} onChange={(event) => setDestinationStopId(event.target.value)}>
            {stops.map((s) => <option key={`dest:${s.id}`} value={s.id}>{s.sequence}. {s.name}</option>)}
          </select>
        </label>
      </div>
      <div className="getOffSoonCommand">
        <strong>{modeText}</strong>
        <span>Current: {current?.name || "—"} → Destination: {destination?.name || "—"}</span>
      </div>
      <ol className="getOffSoonSteps">
        <li>Keep this card open while riding.</li>
        <li>When it says 2 stops left, prepare to move safely.</li>
        <li>When it says 1 stop left, press the bus stop button.</li>
      </ol>
    </Card>
  );
}

function routeSearchText(route) {
  return [route?.route_id, route?.route_short_name, route?.route_long_name, route?.route_desc, route?.route_readable_name, routeReadableName(route)]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function routeGroupSearchText(group) {
  return [group.lineId, ...group.variants.map(routeSearchText)].join(" ").toLowerCase();
}

function formatGtfsClock(value) {
  if (!value) return "—";
  const parts = String(value).split(":");
  if (parts.length < 2) return String(value);
  return `${parts[0].padStart(2, "0")}:${parts[1].padStart(2, "0")}`;
}

function routeDirectionLabel(route) {
  const label = deriveRouteVariantLabel(route);
  const cleaned = String(label || routeLongName(route) || routeReadableName(route) || route?.route_id || "").replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned === "No variant details") return routeReadableName(route, "Route");
  return cleaned;
}

function routeGroupDirectionLines(group, max = 2) {
  const unique = [];
  const seen = new Set();
  for (const route of group?.variants || []) {
    const line = routeDirectionLabel(route);
    const key = line.toLowerCase();
    if (!line || seen.has(key)) continue;
    seen.add(key);
    unique.push(line);
    if (unique.length >= max) break;
  }
  return unique;
}

function splitRouteDirection(label) {
  const text = String(label || "").replace(/\s+/g, " ").trim();
  if (!text) return { from: "Departure stop", to: "Destination stop" };
  const arrowParts = text.split(/\s*→\s*/).map((part) => part.trim()).filter(Boolean);
  if (arrowParts.length >= 2) return { from: arrowParts[0], to: arrowParts[arrowParts.length - 1] };
  const dashParts = text.split(/\s+-\s+/).map((part) => part.trim()).filter(Boolean);
  if (dashParts.length >= 2) return { from: dashParts[0], to: dashParts[dashParts.length - 1] };
  return { from: text, to: "Destination stop" };
}

function routeSummaryKey(city, route) {
  return `${city}:${route?.route_id || route?.route_short_name || "route"}`;
}

function summarizeRouteStopsPayload(payload, fallbackRoute) {
  const timetable = Array.isArray(payload?.timetable) ? payload.timetable : [];
  const stops = Array.isArray(payload?.stops) ? payload.stops : [];
  const sorted = timetable.slice().sort((a, b) => String(a.departure_time || "99:99:99").localeCompare(String(b.departure_time || "99:99:99")));
  const firstTrip = sorted[0] || null;
  const lastTrip = sorted[sorted.length - 1] || null;
  const fallbackTerminals = splitRouteDirection(routeDirectionLabel(fallbackRoute));
  const firstStop = stops[0] || null;
  const lastStop = stops[stops.length - 1] || null;
  return {
    status: "ready",
    departureStop: firstTrip?.first_stop_name || firstStop?.stop_name || fallbackTerminals.from,
    destinationStop: firstTrip?.last_stop_name || lastStop?.stop_name || fallbackTerminals.to,
    firstDeparture: formatGtfsClock(firstTrip?.departure_time || firstStop?.departure_time),
    lastDeparture: formatGtfsClock(lastTrip?.departure_time),
    firstArrival: formatGtfsClock(firstTrip?.arrival_time || lastStop?.arrival_time),
    lastArrival: formatGtfsClock(lastTrip?.arrival_time),
    stopCount: stops.length || firstTrip?.stop_count || null,
    tripCount: timetable.length || payload?.trip_count || null,
  };
}

function RoutesListScreen({ city, cities, setCity, routes, routeColors, favoritesSet, onToggleFav, onOpenRoute, onOpenMapRoute }) {
  const routeGroups = useMemo(() => groupRoutesForDisplay(routes), [routes]);
  const [expandedGroups, setExpandedGroups] = useState(() => new Set());
  const [routeSummaries, setRouteSummaries] = useState({});
  const [query, setQuery] = useState("");
  const [filterMode, setFilterMode] = useState("all"); // all | saved
  const cityName = cityLabelForId(city, cities);

  useEffect(() => {
    setExpandedGroups(new Set());
    setRouteSummaries({});
    setQuery("");
    setFilterMode("all");
  }, [city, routes]);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return routeGroups.filter((group) => {
      const hasSaved = group.variants.some((route) => favoritesSet.has(`${city}:${route.route_id}`));
      if (filterMode === "saved" && !hasSaved) return false;
      if (!q) return true;
      return routeGroupSearchText(group).includes(q);
    });
  }, [routeGroups, query, filterMode, favoritesSet, city]);

  const summary = useMemo(() => {
    const savedVariants = routes.filter((route) => favoritesSet.has(`${city}:${route.route_id}`)).length;
    return {
      lines: routeGroups.length,
      patterns: routes.length,
      saved: savedVariants,
      shown: filteredGroups.reduce((acc, group) => acc + group.variants.length, 0),
    };
  }, [routeGroups, routes, favoritesSet, city, filteredGroups]);

  const ensureRouteSummary = useCallback((route) => {
    if (!route?.route_id) return;
    const key = routeSummaryKey(city, route);
    let shouldLoad = false;
    setRouteSummaries((prev) => {
      if (prev[key]?.status === "ready" || prev[key]?.status === "loading") return prev;
      shouldLoad = true;
      return { ...prev, [key]: { status: "loading" } };
    });
    if (!shouldLoad) return;
    fetchJSON(`${API_BASE}/${encodeURIComponent(city)}/route-stops?route_id=${encodeURIComponent(route.route_id)}`)
      .then((payload) => {
        setRouteSummaries((prev) => ({ ...prev, [key]: summarizeRouteStopsPayload(payload, route) }));
      })
      .catch((error) => {
        setRouteSummaries((prev) => ({ ...prev, [key]: { status: "error", message: error?.message || "Schedule unavailable" } }));
      });
  }, [city]);

  useEffect(() => {
    for (const group of filteredGroups) {
      const primary = group.variants[0];
      if (primary) ensureRouteSummary(primary);
    }
  }, [filteredGroups, ensureRouteSummary]);

  const toggleGroup = (group) => {
    const lineId = group.lineId;
    const primary = group.variants[0];
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(lineId)) next.delete(lineId);
      else {
        next.add(lineId);
        ensureRouteSummary(primary);
      }
      return next;
    });
  };

  const collapseAll = () => setExpandedGroups(new Set());

  return (
    <div className="shell routesPhase3Shell">
      <AppBar
        title="Routes"
        left={null}
        right={null}
      />

      <CityRail city={city} cities={cities} onSelectCity={setCity} />

      <div className="routesLeanControls" aria-label="Route filters">
        <div className="routesSearchInputWrap routesSearchInputWrapLean">
          <SearchIcon />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search route number, destination, or route id"
            aria-label="Search routes"
          />
          {query ? <button type="button" onClick={() => setQuery("")}>Clear</button> : null}
        </div>
        <div className="routesFilterRow routesFilterRowLean">
          <button type="button" className={`chip ${filterMode === "all" ? "active" : ""}`} onClick={() => setFilterMode("all")}>All routes</button>
          <button type="button" className={`chip ${filterMode === "saved" ? "active" : ""}`} onClick={() => setFilterMode("saved")}>Saved only</button>
          <button type="button" className="chip" onClick={collapseAll}>Collapse cards</button>
        </div>
      </div>

      <div className="routesResultsHeader">
        <div>
          <div className="h2">Route lines</div>
          <div className="muted">Showing {filteredGroups.length} line{filteredGroups.length === 1 ? "" : "s"} • {summary.shown} pattern{summary.shown === 1 ? "" : "s"}</div>
        </div>
        <span className="plannerSelectionTag">Tap to expand</span>
      </div>

      <div className="routesSelectionList">
        {filteredGroups.map((group) => {
          const primary = group.variants[0];
          const color = routeColors.get(primary?.route_id) || safeHex(primary?.route_color) || "#008000";
          const expanded = expandedGroups.has(group.lineId);
          const favoriteCount = group.variants.filter((r) => favoritesSet.has(`${city}:${r.route_id}`)).length;
          const directionLines = routeGroupDirectionLines(group, 2);
          const primarySummary = routeSummaries[routeSummaryKey(city, primary)] || null;
          const fallbackTerminals = splitRouteDirection(directionLines[0] || routeDirectionLabel(primary));
          const departureStop = primarySummary?.departureStop || fallbackTerminals.from;
          const destinationStop = primarySummary?.destinationStop || fallbackTerminals.to;
          const firstDeparture = primarySummary?.firstDeparture || "—";
          const lastDeparture = primarySummary?.lastDeparture || "—";
          const firstArrival = primarySummary?.firstArrival || "—";
          const lastArrival = primarySummary?.lastArrival || "—";

          return (
            <article key={`${city}:${group.lineId}`} className={`routeSelectionCard ${expanded ? "open" : ""}`}>
              <button
                type="button"
                className="routeScrollRow"
                onClick={() => toggleGroup(group)}
                aria-expanded={expanded}
              >
                <span className="routeScrollBadge" style={{ background: color }}>{group.lineId}</span>
                <span className="routeScrollCopy">
                  <span className="routeScrollTitle">Route {group.lineId} • {cityName}</span>
                  <span className="routeScrollDirections">
                    {(directionLines.length ? directionLines : [routeGroupReadableName(group)]).map((line, idx) => (
                      <span key={`${group.lineId}:dir:${idx}`}>{line}</span>
                    ))}
                  </span>
                  <span className="routeScrollMeta">
                    {group.variants.length} pattern{group.variants.length === 1 ? "" : "s"}
                    {favoriteCount ? ` • ${favoriteCount} saved` : ""}
                    {` • ${cityName}`}
                  </span>
                </span>
                <span className="routeScrollChevron" aria-hidden="true">{expanded ? "⌃" : "⌄"}</span>
              </button>

              {expanded ? (
                <div className="routeExpandedBody">
                  <div className="routeExpandedActions">
                    <button type="button" className="routePillButton" onClick={() => onOpenRoute(primary)}>◷ Schedule</button>
                    <button type="button" className="routePillButton" onClick={() => (onOpenMapRoute ? onOpenMapRoute(primary) : onOpenRoute(primary))}>▱ Map</button>
                  </div>

                  <div className="routeTerminalPanel">
                    <div className="routeTerminalLine" aria-hidden="true"><span /><i /></div>
                    <div className="routeTerminalRows">
                      <div className="routeTerminalRow">
                        <div>
                          <strong>{departureStop}</strong>
                          <span>Departure stop</span>
                        </div>
                        <div className="routeTerminalTimes">
                          <span>First: <b>{primarySummary?.status === "loading" ? "…" : firstDeparture}</b></span>
                          <span>Last: <b>{primarySummary?.status === "loading" ? "…" : lastDeparture}</b></span>
                        </div>
                      </div>
                      <div className="routeTerminalRow">
                        <div>
                          <strong>{destinationStop}</strong>
                          <span>Destination stop</span>
                        </div>
                        <div className="routeTerminalTimes">
                          <span>First: <b>{primarySummary?.status === "loading" ? "…" : firstArrival}</b></span>
                          <span>Last: <b>{primarySummary?.status === "loading" ? "…" : lastArrival}</b></span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {primarySummary?.status === "error" ? (
                    <div className="routeMiniWarning">Schedule times are unavailable for this line right now. You can still open the route map or pattern.</div>
                  ) : null}

                  <div className="routeExpandedVariants">
                    {group.variants.map((route) => {
                      const key = `${city}:${route.route_id}`;
                      const variantColor = routeColors.get(route.route_id) || safeHex(route.route_color) || color;
                      const saved = favoritesSet.has(key);
                      return (
                        <div
                          key={key}
                          className="routeVariantRow routeVariantRowSelection"
                          role="button"
                          tabIndex={0}
                          onClick={() => onOpenRoute(route)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onOpenRoute(route);
                            }
                          }}
                        >
                          <div className="routeVariantLeading">
                            <span className="routeVariantDot" style={{ background: variantColor }} />
                            <div>
                              <div className="routeVariantTitle">{routeDirectionLabel(route)}</div>
                              <div className="muted">Pattern ID {route.route_id} • {cityName}</div>
                            </div>
                          </div>
                          <div className="routeVariantActions" onClick={(e) => e.stopPropagation()}>
                            <button type="button" className={`starBtn ${saved ? "starOn" : ""}`} onClick={() => onToggleFav(city, route)} aria-label="Toggle favorite">
                              <HeartIcon filled={saved} />
                            </button>
                            <button type="button" className="routeOpenArrow" onClick={() => onOpenRoute(route)} aria-label="Open route">›</button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </article>
          );
        })}

        {!filteredGroups.length ? (
          <Card className="routesEmptyCard">
            <div className="emptyResultState__icon">🔎</div>
            <div>
              <div className="h2">No matching routes</div>
              <div className="muted">Try another route number, destination, or switch back to all routes.</div>
              <button className="chip" type="button" onClick={() => { setQuery(""); setFilterMode("all"); }}>Reset filters</button>
            </div>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

function RouteDetailScreen({
  city,
  cities = [],
  setCity,
  route,
  color,
  isFav,
  onToggleFav,
  onBack,
  goMapWithRoute,
  onShareRoute,
  onShareFollow,
  onLockRoute,
  routeStops,
  routeShapePoints,
  routeStopsLoading,
  routeTimetable,
  routeTimetableLoading,
  vehicles = [],
  showStopTimeline = false,
  getOffSoonMode = false,
}) {
  const short = route?.route_short_name || route?.route_id || "—";
  const readableName = routeReadableName(route);
  const name = route?.route_long_name || route?.route_desc || "";
  const mappedStops = useMemo(() => {
    return (routeStops || [])
      .map((s) => ({ ...s, lat: Number(s.stop_lat ?? s.lat), lon: Number(s.stop_lon ?? s.lon) }))
      .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon));
  }, [routeStops]);
  const firstStop = routeStops?.[0] || null;
  const lastStop = routeStops?.[routeStops.length - 1] || null;
  const liveForRoute = useMemo(() => {
    const label = String(short || "");
    const routeId = String(route?.route_id || "");
    return (vehicles || []).filter((v) => {
      const cand = String(v.route_short_name ?? v.route ?? v.route_id ?? v.routeId ?? "");
      const vid = String(v.route_id ?? v.routeId ?? "");
      return cand === label || vid === routeId;
    });
  }, [vehicles, short, route]);

  return (
    <div className="shell routeDetailPhase3Shell">
      <AppBar
        title="Route Details"
        left={
          <IconButton onClick={onBack} title="Back">
            ←
          </IconButton>
        }
        right={
          <button
            type="button"
            className={`starBtn bigStar ${isFav ? "starOn" : ""}`}
            onClick={onToggleFav}
            title="Favorite"
          >
            <HeartIcon filled={isFav} />
          </button>
        }
      />
      <CityRail city={city} cities={cities} onSelectCity={setCity} />

      <Card className="routeDetailHeroCard">
        <div className="routeDetailHeroTop">
          <div className="routeBadgeHero" style={{ background: color }}>{short}</div>
          <div className="routeDetailHeroCopy">
            <div className="quickPlannerSheet__eyebrow">Route pattern</div>
            <div className="routeDetailTitle">{readableName}</div>
            <div className="muted">Official pattern {route.route_id} • {cityLabelForId(city, cities)}</div>
            <div className="routeDetailTags">
              <span>{routeStops?.length || 0} stops</span>
              <span>{routeTimetable?.length || 0} trips</span>
              <span>{liveForRoute.length} live vehicle{liveForRoute.length === 1 ? "" : "s"}</span>
              {isFav ? <span>Saved</span> : null}
            </div>
          </div>
        </div>

        <div className="routeDetailActions">
          <button className="btn routeDetailPrimary" onClick={goMapWithRoute}>See Live Locations</button>
          <button className="chip" type="button" onClick={() => onLockRoute(route)}>Lock route</button>
          <button className="chip" type="button" onClick={() => onShareRoute(route)}>Send route</button>
          <button className="chip" type="button" onClick={() => onShareFollow?.({ route })}>Share follow</button>
          <button className="chip" type="button" onClick={onToggleFav}>{isFav ? "Remove favorite" : "Save route"}</button>
        </div>
      </Card>

      <div className="routeDetailGrid">
        <div className="routeDetailMainStack">
          {routeStopsLoading ? (
            <div className="loadingStrip"><span /> Loading mapped route pattern…</div>
          ) : (
            <RoutePathPreview routeStops={routeStops} shapePoints={routeShapePoints} color={color} routeLabel={readableName} onOpenMap={goMapWithRoute} />
          )}

          {showStopTimeline ? (
            <Card className="routeStopsCardPhase3">
              <div className="routeSectionHeader">
                <div>
                  <div className="h2">Stop-by-stop timeline</div>
                  <div className="muted">
                    {firstStop?.stop_name || "Start"} → {lastStop?.stop_name || "End"}
                  </div>
                </div>
                <span className="plannerSelectionTag">{routeStops?.length || 0} stops</span>
              </div>
              <hr className="sep" />
              {routeStopsLoading ? (
                <div className="loadingStrip"><span /> Loading stops…</div>
              ) : routeStops?.length ? (
                <div className="routeStopTimeline">
                  {routeStops.slice(0, 32).map((s, idx) => {
                    const isTerminal = idx === 0 || idx === Math.min(routeStops.length, 32) - 1;
                    return (
                      <div key={`${s.stop_id}:${s.stop_sequence}`} className={`routeStopTimelineRow ${isTerminal ? "terminal" : ""}`}>
                        <div className="routeStopTimelineMarker" style={{ borderColor: color }}>
                          <span style={{ background: isTerminal ? color : "#FFFFFF" }}>{s.stop_sequence || idx + 1}</span>
                        </div>
                        <div className="routeStopTimelineCard">
                          <div>
                            <div className="routeVariantTitle">{s.stop_name || s.stop_id}</div>
                            <div className="muted">{s.stop_id}</div>
                          </div>
                          <div className="routeStopTimePills">
                            <span>{formatGtfsClock(s.arrival_time)}</span>
                            <span>{formatGtfsClock(s.departure_time)}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {routeStops.length > 32 ? <div className="muted routeListLimitNote">Showing first 32 of {routeStops.length} stops.</div> : null}
                </div>
              ) : (
                <div className="emptyInlineState"><div className="emptyInlineState__icon">🚏</div><div>No derived stop sequence found for this route.</div></div>
              )}
            </Card>
          ) : (
            <Card className="routeStopsCompactCard">
              <div className="routeSectionHeader">
                <div>
                  <div className="h2">Stop-by-stop timeline is hidden</div>
                  <div className="muted">{routeStops?.length || 0} stops available. Enable the timeline in Settings when you want a full vertical stop list.</div>
                </div>
                <span className="plannerSelectionTag">Optional</span>
              </div>
            </Card>
          )}

          {getOffSoonMode ? <GetOffSoonPanel routeStops={routeStops} routeName={readableName} /> : null}
        </div>

        <div className="routeDetailSideStack">
          <Card className="routeQuickFactsCard">
            <div className="quickPlannerSheet__eyebrow">Quick facts</div>
            <div className="routeFactsGrid">
              <div><span>Mapped stops</span><strong>{mappedStops.length}</strong></div>
              <div><span>Trips today</span><strong>{routeTimetable?.length || 0}</strong></div>
              <div><span>Live now</span><strong>{liveForRoute.length}</strong></div>
              <div><span>Saved</span><strong>{isFav ? "Yes" : "No"}</strong></div>
            </div>
          </Card>

          <Card className="routeTimetableCardPhase3">
            <div className="routeSectionHeader">
              <div>
                <div className="h2">Trip timetable</div>
                <div className="muted">Upcoming pattern departures from the first stop.</div>
              </div>
              <LiveBadge />
            </div>
            <hr className="sep" />
            {routeTimetableLoading ? (
              <div className="loadingStrip"><span /> Loading timetable…</div>
            ) : routeTimetable?.length ? (
              <div className="routeTimetableList">
                {routeTimetable.slice(0, 12).map((t) => (
                  <div key={t.trip_id} className="routeTimetableRow">
                    <div className="routeTimetableTime" style={{ background: color }}>{formatGtfsClock(t.departure_time)}</div>
                    <div className="routeTimetableCopy">
                      <div className="routeVariantTitle">{t.first_stop_name || "Start"} → {t.last_stop_name || "End"}</div>
                      <div className="muted">
                        Arrives {formatGtfsClock(t.arrival_time)} • {t.stop_count || "?"} stops{t.trip_headsign ? ` • ${t.trip_headsign}` : ""}
                      </div>
                    </div>
                  </div>
                ))}
                {routeTimetable.length > 12 ? <div className="muted routeListLimitNote">Showing first 12 of {routeTimetable.length} trips.</div> : null}
              </div>
            ) : (
              <div className="emptyInlineState"><div className="emptyInlineState__icon">🕒</div><div>No timetable trips found for this route.</div></div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function StopDetailSheet({
  stop,
  departures,
  loading,
  error,
  onClose,
  onOpenRoute,
  onViewMap,
  onBoardHere,
}) {
  if (!stop) return null;

  const walkMinutes = walkingMinutesFromMeters(stop.distance_m);

  return (
    <div className="sheetBackdrop" onClick={onClose}>
      <div className="sheetCard" onClick={(e) => e.stopPropagation()}>
        <div className="sheetHandle" />
        <div className="row sheetHeader">
          <div>
            <div className="h2">{stop.stop_name}</div>
            <div className="muted">{formatMeters(stop.distance_m)} away • {walkMinutes ?? "—"} min walk</div>
          </div>
          <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}><button className="btn btnSmall" type="button" onClick={() => onBoardHere?.(stop)}>I’m at this stop</button><button className="chip" type="button" onClick={onClose}>Close</button></div>
        </div>

        <div className="sheetSection">
          <div className="sheetSection__title">Upcoming departures</div>
          {loading ? <div className="muted">Loading full stop board…</div> : null}
          {error ? <div className="err">{error}</div> : null}

          {!loading && !error && departures?.length ? (
            <div className="stack">
              {departures.map((dep, idx) => {
                const catchability = catchabilityLabel(walkMinutes, dep.minutes);
                return (
                  <div className="stopDetailDeparture" key={`${stop.stop_id}:${dep.trip_id || dep.route_id}:${idx}`}>
                    <div className="stopDetailDeparture__main">
                      <div className="nearestDeparture__route">
                        <Pill>{dep.route_short_name || dep.route_name || dep.route_id || "BUS"}</Pill>
                        <div>
                          <div className="h3">{dep.route_name || dep.route_id || "Upcoming service"}</div>
                          <div className="muted">Departs in {Number.isFinite(dep.minutes) ? `${dep.minutes} min` : dep.departure_time || "—"}</div>
                        </div>
                      </div>
                      <span className={`catchBadge catchBadge--${catchability.tone}`}>{catchability.label}</span>
                    </div>
                    <div className="stopDetailDeparture__meta">
                      <div className="muted">Toward stop {dep.to_stop_id || "—"}</div>
                      <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
                        <button className="chip" type="button" onClick={() => onViewMap(stop)}>View on map</button>
                        <button className="chip" type="button" onClick={() => onOpenRoute(dep)}>Open route</button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}

          {!loading && !error && !departures?.length ? (
            <div className="muted">No upcoming departures returned for this stop.</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}


function BoardingModeScreen({ stop, departures = [], allStops = [], userLocation, setUserLocation, onClose, onOpenLive, onPanic }) {
  const [localLocation, setLocalLocation] = useState(userLocation || null);

  useEffect(() => {
    if (localLocation) return;
    requestCurrentLocation({ timeout: 8000, maximumAge: 15000 })
      .then((coords) => {
        setLocalLocation(coords);
        setUserLocation?.(coords);
      })
      .catch(() => {});
  }, [localLocation, setUserLocation]);

  const nextDeparture = useMemo(() => {
    return (departures || [])
      .map((dep, idx) => ({ ...dep, idx, minutes: Number.isFinite(Number(dep.minutes)) ? Number(dep.minutes) : minutesUntil(dep.departure_time) }))
      .filter((dep) => !Number.isFinite(dep.minutes) || dep.minutes >= -2)
      .sort((a, b) => (Number.isFinite(a.minutes) ? a.minutes : 9999) - (Number.isFinite(b.minutes) ? b.minutes : 9999))[0] || null;
  }, [departures]);
  const selected = normalizeStopPoint(stop);
  const warning = useMemo(() => wrongSideWarningForStop({ userLocation: localLocation, selectedStop: selected, allStops }), [localLocation, selected, allStops]);
  const walkMinutes = Number.isFinite(Number(stop?.distance_m)) ? walkingMinutesFromMeters(Number(stop.distance_m)) : null;
  const catchability = catchabilityLabel(walkMinutes ?? 0, Number(nextDeparture?.minutes));

  if (!stop) return null;

  return (
    <div className="boardingOverlay">
      <div className="boardingCard card">
        <div className="boardingHeader">
          <div>
            <div className="sectionEyebrow">I’M AT THE STOP</div>
            <div className="boardingTitle">{stopDisplayName(stop)}</div>
            <div className="muted">{stopIdValue(stop)} {Number.isFinite(Number(stop?.distance_m)) ? `• ${formatMeters(Number(stop.distance_m))} from you` : ""}</div>
          </div>
          <button className="chip" type="button" onClick={onClose}>Close</button>
        </div>

        {warning ? (
          <div className="wrongSideWarning">
            <strong>Wrong-side-of-road check</strong>
            <p>{warning.message}</p>
            <button className="chip" type="button" onClick={() => onOpenLive?.(warning.nearest)}>Show nearest stop</button>
          </div>
        ) : (
          <div className="safeStopBanner">Stop check looks OK. Still confirm the route number and direction on the bus display.</div>
        )}

        <BoardingConfirmationCard departure={nextDeparture} />

        <div className="boardingFocusGrid">
          <div><span>Next bus</span><strong>{nextDeparture?.route_short_name || nextDeparture?.route_name || nextDeparture?.route_id || "—"}</strong><em>{nextDeparture ? `leaves in ${Number.isFinite(nextDeparture.minutes) ? nextDeparture.minutes : "?"} min` : "No departure loaded"}</em></div>
          <div><span>Direction</span><strong>{nextDeparture?.route_name || nextDeparture?.trip_headsign || "Check sign"}</strong><em>Use vehicle display before boarding</em></div>
          <div><span>Catchability</span><strong>{catchability.label}</strong><em>{walkMinutes ? `${walkMinutes} min walk estimate` : "Already at stop mode"}</em></div>
        </div>

        <div className="boardingActionGrid">
          <button className="btn dangerAction" type="button" onClick={onPanic}>Don’t let me miss it</button>
          <button className="btn" type="button" onClick={() => onOpenLive?.(stop)}>Open live map</button>
        </div>
      </div>
    </div>
  );
}

function PanicScreen({ plan, nearestBoard = [], walkingSpeedMpm, userLocation, requestNearby, onBack, onOpenLive }) {
  const itinerary = firstItineraryFromPlan(plan);
  const firstLeg = itinerary?.legs?.[0] || null;
  const nearestStop = nearestBoard?.[0] || null;
  const nextDeparture = nearestStop?.departures?.[0] || null;
  const nextMinutes = Number.isFinite(Number(nextDeparture?.minutes)) ? Number(nextDeparture.minutes) : minutesUntil(firstLeg?.departure_time);
  const distanceMeters = Number(nearestStop?.distance_m);
  const walkMinutes = Number.isFinite(distanceMeters) ? Math.max(1, Math.ceil(distanceMeters / Math.max(35, Number(walkingSpeedMpm) || 75))) : Number(itinerary?.walking_minutes ?? 0);
  const safetyMargin = Number.isFinite(nextMinutes) ? nextMinutes - walkMinutes : null;
  const primaryRoute = firstLeg?.route_name || nextDeparture?.route_short_name || nextDeparture?.route_id || "Bus";
  const targetStop = firstLeg?.from_stop?.name || nearestStop?.stop_name || "nearest stop";
  const status = !Number.isFinite(nextMinutes)
    ? "Check route"
    : safetyMargin >= 5
      ? "Walk calmly now"
      : safetyMargin >= 0
        ? "Walk now — tight"
        : "Likely missed — recover";

  return (
    <div className="panicShell">
      <AppBar title="Don’t Let Me Miss It" left={<IconButton onClick={onBack} title="Back">←</IconButton>} right={null} />
      <section className="panicHero card">
        <div className="sectionEyebrow">PANIC-SAFE MODE</div>
        <div className="panicCommand">{status}</div>
        <div className="panicSubline">Go to <strong>{targetStop}</strong> for <strong>{primaryRoute}</strong>.</div>
      </section>
      <div className="panicGrid">
        <Card className="panicMetric"><span>Bus leaves in</span><strong>{Number.isFinite(nextMinutes) ? `${nextMinutes} min` : "—"}</strong></Card>
        <Card className="panicMetric"><span>Walk estimate</span><strong>{walkMinutes || "—"} min</strong></Card>
        <Card className="panicMetric"><span>Safety margin</span><strong>{Number.isFinite(safetyMargin) ? `${safetyMargin} min` : "—"}</strong></Card>
      </div>
      <Card className="panicInstructionCard">
        <ol>
          <li>Start walking now; do not browse other screens.</li>
          <li>Confirm the bus number and direction before boarding.</li>
          <li>If the margin is negative or the bus is gone, press recovery and choose the next option.</li>
        </ol>
        <div className="boardingActionGrid">
          <button className="btn" type="button" onClick={requestNearby}>Refresh nearby buses</button>
          <button className="btn" type="button" onClick={() => onOpenLive?.(nearestStop)}>Open live map</button>
        </div>
      </Card>
    </div>
  );
}

function FavoritesScreen({
  favorites,
  cities = [],
  onRemove,
  onRename,
  onOpenRouteFromFav,
  onShowLiveFromFav,
  onBrowseRoutes,
  routeColors,
  vehicles,
}) {
  const groupedFavorites = useMemo(() => {
    const groups = new Map();
    for (const favorite of favorites || []) {
      const key = favorite.city || "unknown";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(favorite);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [favorites]);

  const liveRouteLabels = useMemo(() => {
    const counts = new Map();
    for (const vehicle of vehicles || []) {
      const label = vehicleRouteLabel(vehicle);
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return counts;
  }, [vehicles]);

  const favoriteCityCount = useMemo(() => new Set((favorites || []).map((f) => f.city)).size, [favorites]);
  const favoriteLiveCount = useMemo(() => {
    return (favorites || []).reduce((total, favorite) => {
      const label = String(favorite.route_short_name || favorite.route_id || "");
      return total + (liveRouteLabels.get(label) || 0);
    }, 0);
  }, [favorites, liveRouteLabels]);

  return (
    <div className="shell favoritesPhase5Shell">
      <AppBar
        title="Favorites"
        left={null}
        right={<button className="chip favoritesTopAction" type="button" onClick={onBrowseRoutes}>Browse</button>}
      />

      <section className="favoritesHeroPhase5 card">
        <div className="favoritesHeroCopy">
          <div className="sectionEyebrow">SAVED NETWORK</div>
          <div className="heroTitle">Your fast route board</div>
          <div className="heroSubtitle">Saved route patterns, live availability, and quick actions are now grouped into one operational surface.</div>
        </div>
        <div className="favoritesHeroStats">
          <div className="favoriteStatCard"><span>Saved routes</span><strong>{favorites.length}</strong><em>stored locally</em></div>
          <div className="favoriteStatCard"><span>Cities</span><strong>{favoriteCityCount}</strong><em>with saved lines</em></div>
          <div className="favoriteStatCard"><span>Live buses</span><strong>{favoriteLiveCount}</strong><em>on saved lines</em></div>
        </div>
      </section>

      {!favorites.length ? (
        <section className="favoriteEmptyPhase5 card">
          <div className="favoriteEmptyIcon">♡</div>
          <div>
            <div className="h2">No favorites yet</div>
            <div className="muted" style={{ marginTop: 6 }}>
              Save a route from the Routes screen and it will appear here with a one-tap route detail, live tracking shortcut, and remove action.
            </div>
          </div>
          <button className="btn favoriteEmptyButton" type="button" onClick={onBrowseRoutes}>Browse routes</button>
        </section>
      ) : (
        <div className="favoritesCityStack">
          {groupedFavorites.map(([groupCity, items]) => (
            <section className="favoritesCityGroup card" key={groupCity}>
              <div className="favoritesCityHeader">
                <div>
                  <div className="h2">{cityLabelForId(groupCity, cities)}</div>
                  <div className="muted">{items.length} saved {items.length === 1 ? "route" : "routes"}</div>
                </div>
                <span className="statusPillNeutral">{items.length}</span>
              </div>

              <div className="favoritesRouteGrid">
                {items.map((favorite) => {
                  const label = favorite.route_short_name || favorite.route_id || "BUS";
                  const readableName = routeReadableName(favorite);
                  const color = routeColors?.get?.(favorite.route_id) || hashColor(label);
                  const liveCount = liveRouteLabels.get(String(label)) || 0;
                  const cityName = cityLabelForId(favorite.city, cities);
                  return (
                    <article className="favoriteRouteCardPhase5" key={`${favorite.city}:${favorite.route_id}`}>
                      <div className="favoriteRouteIdentity">
                        <Pill style={{ background: color }}>{label}</Pill>
                        <div className="favoriteRouteCopy">
                          <strong>{favorite.nickname || routeDisplayLabel(favorite, cities)}</strong>
                          <span>{favorite.nickname ? `${routeDisplayLabel(favorite, cities)} • ${cityName}` : `Official pattern ${favorite.route_id} • ${cityName}`}</span>
                        </div>
                      </div>

                      <div className="favoriteRouteMetaGrid">
                        <div><span>City</span><strong>{cityName}</strong></div>
                        <div><span>Live now</span><strong>{liveCount}</strong></div>
                      </div>

                      <div className="favoriteRouteActions">
                        <button className="chip" type="button" onClick={() => onOpenRouteFromFav(favorite)}>Open route</button>
                        <button className="chip" type="button" onClick={() => onShowLiveFromFav(favorite)}>View live</button>
                        <button className="chip" type="button" onClick={() => onRename(favorite)}>Rename bus</button>
                        <button className="chip chipDanger" type="button" onClick={() => onRemove(favorite)}>Remove</button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function LiveMapScreen({
  city,
  cities,
  setCity,
  stops,
  routes = [],
  vehicles,
  filteredVehicles,
  routeFilter,
  setRouteFilter,
  routeChipList,
  defaultLiveRouteLabels = [],
  defaultCenter,
  selectedMapStop,
  selectedMapStopDepartures = [],
  selectedMapStopLoading = false,
  selectedMapStopError = "",
  setSelectedMapStop,
  selectedStopMarkerRef,
  selectedVehicleId,
  setSelectedVehicleId,
  vehiclesLoading,
  vehiclesError,
  vehiclesUpdatedAt,
  vehiclesRefreshing,
  onRefreshVehicles,
  onLockRoute,
  onSelectRoute,
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [mapBounds, setMapBounds] = useState(null);
  const [mapLayers, setMapLayers] = useState(() => ({
    localStops: true,
    intercityStops: true,
    airportStops: true,
    kiosks: false,
    pharmacies: false,
    supermarkets: false,
    banks: false,
    bicycles: false,
    scooters: false,
    police: false,
    hospitals: false,
  }));
  const [pois, setPois] = useState([]);
  const [poisLoading, setPoisLoading] = useState(false);
  const [poisError, setPoisError] = useState("");
  const [routePatternStops, setRoutePatternStops] = useState([]);
  const [routePatternShapePoints, setRoutePatternShapePoints] = useState([]);
  const [localMapUserLocation, setLocalMapUserLocation] = useState(null);
  const [mapSheetOpen, setMapSheetOpen] = useState(false);
  const [followSelection, setFollowSelection] = useState(true);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, []);

  const enabledPoiLayers = useMemo(
    () => poiLayerDefinitions.map((layer) => layer.key).filter((key) => mapLayers[key]),
    [mapLayers]
  );
  const enabledPoiLayerKey = enabledPoiLayers.join(",");

  useEffect(() => {
    let cancelled = false;
    if (!enabledPoiLayers.length) {
      setPois([]);
      setPoisError("");
      setPoisLoading(false);
      return;
    }
    if (!mapBounds) return;
    if ((mapBounds.zoom || 0) < 13) {
      setPois([]);
      setPoisError("Zoom closer to load service points.");
      setPoisLoading(false);
      return;
    }

    async function loadPois() {
      setPoisLoading(true);
      setPoisError("");
      try {
        const params = new URLSearchParams({
          south: String(mapBounds.south),
          west: String(mapBounds.west),
          north: String(mapBounds.north),
          east: String(mapBounds.east),
          layers: enabledPoiLayerKey,
          limit: "180",
        });
        const payload = await fetchJSON(`${API_BASE}/pois?${params.toString()}`);
        if (!cancelled) setPois(Array.isArray(payload?.pois) ? payload.pois : []);
      } catch (e) {
        if (!cancelled) {
          setPois([]);
          setPoisError(e.message || "Could not load map service points.");
        }
      } finally {
        if (!cancelled) setPoisLoading(false);
      }
    }

    loadPois();
    return () => {
      cancelled = true;
    };
  }, [mapBounds, enabledPoiLayerKey]);

  function toggleMapLayer(key) {
    setMapLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  const activeVehicles = useMemo(() => {
    return (filteredVehicles || [])
      .map((vehicle, idx) => {
        const lat = Number(vehicle.lat ?? vehicle.latitude);
        const lon = Number(vehicle.lon ?? vehicle.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const routeLabel = vehicleRouteLabel(vehicle);
        const ageSeconds = vehicleAgeSeconds(vehicle, nowMs);
        const color = routeChipList.find((x) => x.label === routeLabel)?.color || "var(--teal)";
        return {
          raw: vehicle,
          idx,
          id: vehicleIdentity(vehicle, `vehicle-${idx}`),
          lat,
          lon,
          routeLabel,
          headsign: vehicleHeadSign(vehicle),
          ageSeconds,
          tone: vehicleFreshnessTone(ageSeconds),
          color,
          predicted: false,
        };
      })
      .filter(Boolean);
  }, [filteredVehicles, routeChipList, nowMs]);

  const selectedRouteForFilter = useMemo(() => {
    if (!routeFilter || routeFilter === LIVE_ROUTE_FILTER_DEFAULT) return null;
    return (routes || []).find((route) => routePublicLabel(route) === routeFilter || String(route.route_id) === String(routeFilter)) || null;
  }, [routes, routeFilter]);

  useEffect(() => {
    let cancelled = false;
    if (!selectedRouteForFilter?.route_id) {
      setRoutePatternStops([]);
      setRoutePatternShapePoints([]);
      return;
    }
    async function loadRoutePattern() {
      try {
        const res = await fetchJSON(`${API_BASE}/${city}/route-stops?route_id=${encodeURIComponent(selectedRouteForFilter.route_id)}`);
        if (!cancelled) setRoutePatternStops(Array.isArray(res?.stops) ? res.stops : []);
        if (!cancelled) setRoutePatternShapePoints(Array.isArray(res?.shape_points) ? res.shape_points : []);
      } catch {
        if (!cancelled) setRoutePatternStops([]);
        if (!cancelled) setRoutePatternShapePoints([]);
      }
    }
    loadRoutePattern();
    return () => { cancelled = true; };
  }, [city, selectedRouteForFilter]);

  useEffect(() => {
    if (routeFilter === LIVE_ROUTE_FILTER_DEFAULT) return;
    requestCurrentLocation({ timeout: 7000, maximumAge: 30000 })
      .then((coords) => setLocalMapUserLocation(coords))
      .catch(() => {});
  }, [routeFilter]);

  useEffect(() => {
    if (routeFilter === LIVE_ROUTE_FILTER_DEFAULT || selectedVehicleId || !activeVehicles.length) return;
    let target = activeVehicles[0];
    if (localMapUserLocation) {
      target = [...activeVehicles].sort((a, b) => (
        haversineMeters(localMapUserLocation.lat, localMapUserLocation.lon, a.lat, a.lon) -
        haversineMeters(localMapUserLocation.lat, localMapUserLocation.lon, b.lat, b.lon)
      ))[0];
    }
    if (target?.id) setSelectedVehicleId(target.id);
  }, [routeFilter, activeVehicles, localMapUserLocation, selectedVehicleId, setSelectedVehicleId]);

  const predictedVehicles = useMemo(() => {
    if (routeFilter === LIVE_ROUTE_FILTER_DEFAULT || activeVehicles.length || !routePatternStops.length) return [];
    const points = routePatternStops.map(normalizeStopPoint).filter(Boolean);
    if (!points.length) return [];
    const slot = Math.floor((nowMs / 60000) % points.length);
    const p1 = points[slot];
    const p2 = points[(slot + Math.max(1, Math.floor(points.length / 2))) % points.length] || p1;
    const color = routeChipList.find((x) => x.value === routeFilter || x.label === routeFilter)?.color || "#6B7280";
    return [p1, p2].filter(Boolean).map((point, idx) => ({
      id: `predicted:${routeFilter}:${idx}`,
      lat: point.lat,
      lon: point.lon,
      routeLabel: String(routeFilter),
      headsign: idx === 0 ? "Estimated normal position" : "Estimated return position",
      ageSeconds: null,
      tone: "predicted",
      color,
      predicted: true,
    }));
  }, [routeFilter, activeVehicles.length, routePatternStops, routeChipList, nowMs]);

  const displayVehicles = predictedVehicles.length ? predictedVehicles : activeVehicles;
  const selectedVehicle = displayVehicles.find((vehicle) => vehicle.id === selectedVehicleId) || displayVehicles[0] || null;
  const selectedVehicleTarget = selectedVehicle ? { lat: selectedVehicle.lat, lon: selectedVehicle.lon } : null;
  const predictionMode = predictedVehicles.length > 0;

  const liveLineCount = useMemo(() => {
    return new Set((vehicles || []).map(vehicleRouteLabel).filter(Boolean)).size;
  }, [vehicles]);

  const liveScopeLabel = routeFilter === LIVE_ROUTE_FILTER_DEFAULT
    ? (defaultLiveRouteLabels.length ? "Last + favourites" : "No saved route")
    : (selectedRouteForFilter ? routeReadableName(selectedRouteForFilter) : `Route ${routeFilter}`);

  const routeCounts = useMemo(() => {
    const counts = new Map();
    for (const vehicle of vehicles || []) {
      const label = vehicleRouteLabel(vehicle);
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return counts;
  }, [vehicles]);

  const freshestSeconds = useMemo(() => {
    const ages = activeVehicles
      .map((vehicle) => vehicle.ageSeconds)
      .filter((age) => Number.isFinite(age));
    return ages.length ? Math.min(...ages) : null;
  }, [activeVehicles]);

  const staleCount = activeVehicles.filter((vehicle) => vehicle.tone === "stale").length;
  const activeStopLayer = useMemo(() => currentTransitStopLayer(city, routes), [city, routes]);
  const stopsWithCoordinates = useMemo(() => {
    if (!mapLayers[activeStopLayer]) return [];
    return (stops || [])
      .map((stop) => normalizeStopPoint(stop))
      .filter(Boolean)
      .slice(0, 1200);
  }, [stops, mapLayers, activeStopLayer]);

  const priorityRouteChips = useMemo(() => {
    const wanted = new Set(defaultLiveRouteLabels);
    if (routeFilter && routeFilter !== LIVE_ROUTE_FILTER_DEFAULT) wanted.add(routeFilter);
    const primary = routeChipList.filter((route) => wanted.has(route.label));
    const fallback = routeChipList.slice(0, 14);
    const merged = [...primary, ...fallback.filter((route) => !wanted.has(route.label))];
    return merged.slice(0, 18);
  }, [routeChipList, defaultLiveRouteLabels, routeFilter]);

  function chooseRouteFilter(next) {
    setRouteFilter(next);
    setSelectedVehicleId("");
    setFollowSelection(true);
  }

  useEffect(() => {
    setFollowSelection(true);
  }, [routeFilter, selectedMapStop?.stop_id, selectedVehicleId]);

  return (
    <div className="shell liveShellPhase4">
      <AppBar
        title="Live Tracking"
        left={
          <button className="liveRefreshIconBtn" type="button" onClick={onRefreshVehicles} disabled={vehiclesRefreshing} title="Refresh live vehicles" aria-label="Refresh live vehicles">
            {vehiclesRefreshing ? "⟳" : "↻"}
          </button>
        }
        right={null}
      />

      <CityRail city={city} cities={cities} onSelectCity={setCity} />

      <div className="liveMapControlBar" aria-label="Live map controls">
        <div className="liveMapControlStatus">
          {vehiclesError ? <span className="statusBadgeDanger">Feed issue</span> : <LiveBadge />}
          <span>{displayVehicles.length} vehicles</span>
          <span>{liveLineCount} route{liveLineCount === 1 ? "" : "s"}</span>
          <span>freshest {formatVehicleAge(freshestSeconds)}</span>
        </div>
        <div className="liveMapControlActions">
          <button className="chip liveHeroRefresh" type="button" onClick={onRefreshVehicles} disabled={vehiclesRefreshing}>
            {vehiclesRefreshing ? "Refreshing…" : "Refresh"}
          </button>
          {routeFilter !== LIVE_ROUTE_FILTER_DEFAULT ? <button className="chip" type="button" onClick={() => chooseRouteFilter(LIVE_ROUTE_FILTER_DEFAULT)}>Last + favourites</button> : null}
          <label className="inlineRouteSelect">
            <span>Route</span>
            <select value={routeFilter === LIVE_ROUTE_FILTER_DEFAULT ? "" : routeFilter} onChange={(event) => chooseRouteFilter(event.target.value || LIVE_ROUTE_FILTER_DEFAULT)}>
              <option value="">Last + favourites</option>
              {routeChipList.map((route) => <option key={route.id} value={route.value || route.label}>{route.readableName || route.label}</option>)}
            </select>
          </label>
        </div>
      </div>

      {vehiclesError ? (
        <div className="liveInlineNotice liveInlineNoticeError">
          <strong>Live feed unavailable.</strong> {vehiclesError}
        </div>
      ) : null}
      {predictionMode ? (
        <div className="liveInlineNotice liveInlineNoticePrediction">
          <strong>Estimated mode, not live.</strong> Predicted normal bus positions are shown only because no live GPS point is available.
        </div>
      ) : null}

      <div className="liveWorkspacePhase4">
        <div className="liveMapCardPhase4">
          <div className="liveMapHeaderPhase4">
            <div>
              <div className="h2">Network map</div>
              <div className="muted">Stops are subdued; buses and selected routes are emphasized. Pan and zoom freely after selecting a route or bus.</div>
            </div>
          <div className="liveMapHeaderActions">
            <span className={`liveMapModePill ${followSelection ? "liveMapModePill--follow" : "liveMapModePill--manual"}`}>
              {followSelection ? "Following selection" : "Manual pan/zoom"}
            </span>
            {selectedMapStop ? <button className="chip" type="button" onClick={() => setSelectedMapStop(null)}>Clear stop</button> : null}
            {routeFilter !== LIVE_ROUTE_FILTER_DEFAULT ? <button className="chip" type="button" onClick={() => onLockRoute?.(selectedRouteForFilter || { route_id: routeFilter, route_short_name: routeFilter, route_long_name: `Route ${routeFilter}`, route_readable_name: `Route ${routeFilter}` })}>Lock route</button> : null}
            {selectedVehicle ? <button className="chip" type="button" onClick={() => setSelectedVehicleId("")}>Clear bus</button> : null}
            <button className={`chip ${followSelection ? "active" : ""}`} type="button" onClick={() => setFollowSelection(true)}>Follow focus</button>
          </div>
          </div>
          {!followSelection ? (
            <div className="liveMapManualNotice">
              You are in free pan/zoom mode. Use <strong>Follow focus</strong> to snap back to the selected stop, route, or vehicle.
            </div>
          ) : null}

          <div className="mapWrap liveMapWrapPhase4">
            <MapContainer
              center={selectedVehicle ? [selectedVehicle.lat, selectedVehicle.lon] : selectedMapStop ? [selectedMapStop.lat, selectedMapStop.lon] : defaultCenter}
              zoom={selectedVehicle || selectedMapStop ? 16 : 12}
              minZoom={9}
              maxZoom={18}
              dragging={true}
              touchZoom={true}
              doubleClickZoom={true}
              scrollWheelZoom={true}
              style={{ height: "100%", width: "100%" }}
              whenCreated={(map) => {
                setTimeout(() => map.invalidateSize(), 250);
              }}
            >
              <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              <MapInteractionTracker onInteract={() => setFollowSelection(false)} />
              {followSelection ? <RecenterMap target={selectedVehicleTarget || selectedMapStop} zoom={16} /> : null}
              <MapBoundsReporter onBoundsChange={setMapBounds} />
              <OpenStopPopup target={selectedMapStop} markerRef={selectedStopMarkerRef} />
              {routePatternShapePoints.length > 1 ? (
                <Polyline
                  positions={normalizePolylinePoints(routePatternShapePoints).map((point) => [point.lat, point.lon])}
                  pathOptions={{ color: safeHex(selectedRouteForFilter?.route_color) || "#7C3AED", weight: 6, opacity: 0.78 }}
                />
              ) : null}

              {stopsWithCoordinates.map((s) => {
                const isSelectedStop = selectedMapStop?.stop_id === s.stop_id;
                return (
                  <CircleMarker
                    key={s.stop_id}
                    center={[s.lat, s.lon]}
                    ref={isSelectedStop ? selectedStopMarkerRef : null}
                    radius={isSelectedStop ? 10 : 3}
                    pathOptions={{
                      color: isSelectedStop ? "#FF8A00" : "#1E56DB",
                      weight: isSelectedStop ? 3 : 1,
                      opacity: isSelectedStop ? 1 : 0.42,
                      fillColor: isSelectedStop ? "#FFD166" : "#1E56DB",
                      fillOpacity: isSelectedStop ? 0.56 : 0.16,
                    }}
                    eventHandlers={{
                      click: () => {
                        setSelectedMapStop({
                          stop_id: s.stop_id,
                          stop_name: s.stop_name,
                          lat: s.lat,
                          lon: s.lon,
                          distance_m: s.distance_m ?? null,
                        });
                        setSelectedVehicleId("");
                      },
                    }}
                  >
                    <Popup>
                      {isSelectedStop ? (
                        <MapStopPopupContent
                          stop={selectedMapStop}
                          departures={selectedMapStopDepartures}
                          loading={selectedMapStopLoading}
                          error={selectedMapStopError}
                          routeChipList={routeChipList}
                          onSelectRoute={onSelectRoute}
                        />
                      ) : (
                        <div>
                          <b>{s.stop_name}</b>
                          <div className="muted">{s.stop_id}</div>
                        </div>
                      )}
                    </Popup>
                  </CircleMarker>
                );
              })}

              {displayVehicles.map((vehicle) => (
                <Marker
                  key={vehicle.id}
                  position={[vehicle.lat, vehicle.lon]}
                  icon={createBusIcon({
                    label: vehicle.routeLabel,
                    dotColor: vehicle.color,
                    active: selectedVehicleId === vehicle.id || (routeFilter !== LIVE_ROUTE_FILTER_DEFAULT && routeFilter === vehicle.routeLabel),
                  })}
                  eventHandlers={{ click: () => setSelectedVehicleId(vehicle.id) }}
                >
                  <Popup>
                    <div className="livePopupPhase4">
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <Pill style={{ background: vehicle.color }}>{vehicle.routeLabel}</Pill>
                        <span className={`freshnessPill freshnessPill--${vehicle.tone}`}>{vehicle.predicted ? "Predicted" : formatVehicleAge(vehicle.ageSeconds)}</span>
                      </div>
                      <div className="h3" style={{ marginTop: 8 }}>{vehicle.headsign}</div>
                      <div className="muted">{vehicle.predicted ? "Estimated marker" : `Vehicle ${vehicle.id}`}</div>
                      {vehicle.predicted ? <div className="warningMini">Estimated from timetable pattern, not GPS.</div> : null}
                      <div className="muted">{vehicle.lat.toFixed(5)}, {vehicle.lon.toFixed(5)}</div>
                    </div>
                  </Popup>
                </Marker>
              ))}

              {pois.map((poi) => {
                const lat = Number(poi.lat);
                const lon = Number(poi.lon);
                if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
                const layer = poiLayerDefinitions.find((item) => item.key === poi.category);
                return (
                  <Marker key={poi.id} position={[lat, lon]} icon={createPoiIcon(poi.category)}>
                    <Popup>
                      <div className="livePopupPhase4">
                        <div className="h3">{poi.name || layer?.label || "Map point"}</div>
                        <div className="muted">{layer?.label || poi.category}</div>
                        {poi.tags?.opening_hours ? <div className="muted">{poi.tags.opening_hours}</div> : null}
                      </div>
                    </Popup>
                  </Marker>
                );
              })}
            </MapContainer>


            <div className="liveMapOverlayPhase4">
              <div>
                <div className="liveMapOverlayLabel">{liveScopeLabel}</div>
                <div className="liveMapOverlayTitle">{displayVehicles.length} vehicles • {stopsWithCoordinates.length} stops • {pois.length} service points</div>
              </div>
              {vehiclesRefreshing ? <span className="refreshSpinnerText">Refreshing</span> : <LiveBadge />}
            </div>

            <div className={`mapBottomSheet ${mapSheetOpen ? "open" : ""}`}>
              <button className="mapSheetHandle" type="button" onClick={() => setMapSheetOpen((v) => !v)} aria-expanded={mapSheetOpen}>
                <span />
                <strong>{liveScopeLabel}</strong>
                <em>{displayVehicles.length} buses • freshest {formatVehicleAge(freshestSeconds)}</em>
              </button>
              {mapSheetOpen ? (
                <div className="mapSheetBody">
                  <div className="mapSheetControls">
                    <label className="inlineRouteSelect mapSheetRouteSelect">
                      <span>Route</span>
                      <select value={routeFilter === LIVE_ROUTE_FILTER_DEFAULT ? "" : routeFilter} onChange={(event) => chooseRouteFilter(event.target.value || LIVE_ROUTE_FILTER_DEFAULT)}>
                        <option value="">Last + favourites</option>
                        {routeChipList.map((route) => <option key={route.id} value={route.value || route.label}>{route.readableName || route.label}</option>)}
                      </select>
                    </label>
                    <button className="chip" type="button" onClick={onRefreshVehicles} disabled={vehiclesRefreshing}>{vehiclesRefreshing ? "Refreshing…" : "Refresh"}</button>
                    {routeFilter !== LIVE_ROUTE_FILTER_DEFAULT ? <button className="chip" type="button" onClick={() => chooseRouteFilter(LIVE_ROUTE_FILTER_DEFAULT)}>Last + favourites</button> : null}
                  </div>
                  <div className="mapSheetLayerRow">
                    {[...stopLayerDefinitions, ...poiLayerDefinitions].map((layer) => (
                      <button key={layer.key} type="button" className={`layerToggle layerToggleCompact ${mapLayers[layer.key] ? "active" : ""}`} onClick={() => toggleMapLayer(layer.key)}>
                        <span className="legendDot" style={{ background: layer.color }} />{layer.label}
                      </button>
                    ))}
                  </div>
                  {poisError ? <div className="liveAlertMini">{poisError}</div> : null}
                  {selectedVehicle ? <div className="selectedBusSheet"><Pill style={{ background: selectedVehicle.color }}>{selectedVehicle.routeLabel}</Pill><strong>{selectedVehicle.headsign}</strong><span>{selectedVehicle.predicted ? "Estimated, not live" : formatVehicleAge(selectedVehicle.ageSeconds)}</span></div> : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <aside className="liveSidePanelPhase4 card">
          <div className="routeSectionHeader">
            <div>
              <div className="h2">Live vehicles</div>
              <div className="muted">Tap a row to center the map on that bus.</div>
            </div>
            <span className="statusPillNeutral">{displayVehicles.length}</span>
          </div>

          {vehiclesLoading && !displayVehicles.length ? (
            <div className="liveListStatePhase4">
              <span className="liveStateIcon">⏳</span>
              <strong>Loading live feed</strong>
              <p>Getting current vehicle positions.</p>
            </div>
          ) : null}

          {!vehiclesLoading && !vehiclesError && !displayVehicles.length ? (
            <div className="liveListStatePhase4">
              <span className="liveStateIcon">🚌</span>
              <strong>No vehicles found</strong>
              <p>{routeFilter === LIVE_ROUTE_FILTER_DEFAULT ? "No live vehicles are currently reported for the last route/favourites set. Select another route number on the map." : `No live vehicles are currently reported for route ${routeFilter}.`}</p>
              {routeFilter !== LIVE_ROUTE_FILTER_DEFAULT ? <button className="chip" type="button" onClick={() => chooseRouteFilter(LIVE_ROUTE_FILTER_DEFAULT)}>Back to last + favourites</button> : null}
            </div>
          ) : null}

          {vehiclesError && !displayVehicles.length ? (
            <div className="liveListStatePhase4 liveListStatePhase4--error">
              <span className="liveStateIcon">⚠️</span>
              <strong>Could not load vehicles</strong>
              <p>{vehiclesError}</p>
              <button className="chip" type="button" onClick={onRefreshVehicles}>Retry</button>
            </div>
          ) : null}

          {displayVehicles.length ? (
            <div className="liveVehicleListPhase4">
              {displayVehicles.slice(0, 28).map((vehicle) => (
                <button
                  type="button"
                  key={vehicle.id}
                  className={`liveVehicleRowPhase4 ${selectedVehicleId === vehicle.id ? "selected" : ""}`}
                  onClick={() => setSelectedVehicleId(vehicle.id)}
                >
                  <span className="liveVehicleRouteBadge" style={{ background: vehicle.color }}>{vehicle.routeLabel}</span>
                  <span className="liveVehicleCopy">
                    <strong>{vehicle.headsign}</strong>
                    <em>{vehicle.predicted ? "Estimated, not live" : `Vehicle ${vehicle.id}`}</em>
                  </span>
                  <span className={`freshnessPill freshnessPill--${vehicle.tone}`}>{vehicle.predicted ? "Predicted" : formatVehicleAge(vehicle.ageSeconds)}</span>
                </button>
              ))}
              {displayVehicles.length > 28 ? <div className="muted routeListLimitNote">Showing first 28 vehicles to keep the mobile map fast.</div> : null}
            </div>
          ) : null}
        </aside>
      </div>

      <section className="liveLegendPhase4 card liveLayerLegendPhase7">
        <div className="layerLegendHeader">
          <div>
            <div className="h2">Map layers</div>
            <div className="muted">Transit stops and service points are lazy overlays. POIs load only when switched on and zoomed into the map.</div>
          </div>
          <span className="statusPillNeutral">{poisLoading ? "Loading POIs" : `${pois.length} POIs`}</span>
        </div>
        {poisError ? <div className="liveAlertMini">{poisError}</div> : null}
        <div className="layerToggleGrid">
          {stopLayerDefinitions.map((layer) => (
            <button
              key={layer.key}
              type="button"
              className={`layerToggle ${mapLayers[layer.key] ? "active" : ""}`}
              onClick={() => toggleMapLayer(layer.key)}
            >
              <span className="legendDot" style={{ background: layer.color }} />
              {layer.label}
            </button>
          ))}
          {poiLayerDefinitions.map((layer) => (
            <button
              key={layer.key}
              type="button"
              className={`layerToggle ${mapLayers[layer.key] ? "active" : ""}`}
              onClick={() => toggleMapLayer(layer.key)}
            >
              <span className="legendDot" style={{ background: layer.color }} />
              {layer.label}
            </button>
          ))}
          <div className="liveLegendItem"><span className="legendDot" style={{ background: "#22C55E" }} />Fresh vehicle</div>
          <div className="liveLegendItem"><span className="legendDot" style={{ background: "#F59E0B" }} />Older update</div>
          <div className="liveLegendItem"><span className="legendDot" style={{ background: "#EF4444" }} />Stale data</div>
        </div>
      </section>
    </div>
  );
}

function LockedRouteScreen({ lockedRoute, city, vehicles = [], stops = [], defaultCenter, onUnlock, onShowFull, onShareFollow }) {
  const routeLabel = lockedRoute?.route_short_name || lockedRoute?.label || lockedRoute?.route_id || "BUS";
  const lockedReadableName = routeReadableName(lockedRoute);
  const matchingVehicles = useMemo(() => {
    return (vehicles || [])
      .map((vehicle, idx) => {
        const lat = Number(vehicle.lat ?? vehicle.latitude);
        const lon = Number(vehicle.lon ?? vehicle.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const label = vehicleRouteLabel(vehicle);
        if (String(label) !== String(routeLabel) && String(vehicle.route_id || "") !== String(lockedRoute?.route_id || "")) return null;
        return { ...vehicle, id: vehicleIdentity(vehicle, idx), lat, lon, routeLabel: label };
      })
      .filter(Boolean);
  }, [vehicles, routeLabel, lockedRoute]);
  const centerVehicle = matchingVehicles[0];
  const mapCenter = centerVehicle ? [centerVehicle.lat, centerVehicle.lon] : defaultCenter;

  return (
    <div className="lockedRouteShell">
      <div className="lockedRouteHeader">
        <div>
          <div className="sectionEyebrow">ULTRA LIGHT ROUTE LOCK</div>
          <div className="lockedRouteTitle">{lockedReadableName}</div>
          <div className="muted">Locked route • {city}</div>
        </div>
        <button className="chip chipDanger" type="button" onClick={onUnlock}>Unlock</button>
      </div>
      <div className="lockedRouteMap">
        <MapContainer center={mapCenter} zoom={centerVehicle ? 16 : 12} minZoom={9} maxZoom={18} scrollWheelZoom={true} style={{ height: "100%", width: "100%" }}>
          <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
          {centerVehicle ? <RecenterMap target={{ lat: centerVehicle.lat, lon: centerVehicle.lon }} zoom={16} /> : null}
          {(stops || []).map(normalizeStopPoint).filter(Boolean).slice(0, 350).map((stop) => (
            <CircleMarker key={stop.stop_id} center={[stop.lat, stop.lon]} radius={2.5} pathOptions={{ color: "#1E56DB", weight: 1, fillColor: "#1E56DB", fillOpacity: 0.15, opacity: 0.35 }} />
          ))}
          {matchingVehicles.map((vehicle) => (
            <Marker key={vehicle.id} position={[vehicle.lat, vehicle.lon]} icon={createBusIcon({ label: routeLabel, dotColor: "#22C55E", active: true })}>
              <Popup><b>Route {routeLabel}</b><div className="muted">Vehicle {vehicle.id}</div></Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>
      <div className="lockedRouteFooter">
        <div><span>Visible buses</span><strong>{matchingVehicles.length}</strong></div>
        <div><span>Mode</span><strong>Locked</strong></div>
        <button className="btn" type="button" onClick={() => onShareFollow?.({ route: lockedRoute, vehicle: centerVehicle })}>Share follow</button>
        <button className="btn" type="button" onClick={onShowFull}>Full map</button>
      </div>
    </div>
  );
}

function InterestsScreen({ city, cities, setCity }) {
  const placeholders = [
    ["Sightseeing", "Castles, old towns, museums, beaches, viewpoints"],
    ["Food stops", "Local food, bakeries, coffee, kiosks near routes"],
    ["Day trips", "Simple route-based trips for visitors and locals"],
    ["Accessibility", "Low-walk ideas, hospitals, pharmacies, shaded stops"],
  ];
  return (
    <div className="shell interestsShell">
      <AppBar
        title="Interests"
        left={null}
        right={null}
      />
      <CityRail city={city} cities={cities} onSelectCity={setCity} />
      <section className="interestsHero card">
        <div className="sectionEyebrow">MINI GUIDE PLACEHOLDER</div>
        <div className="heroTitle">Activities, sightseeing, and useful places</div>
        <div className="heroSubtitle">This screen is wired into navigation now. Later it can be populated from curated Cyprus content, OpenStreetMap categories, local events, and operator-approved route guides.</div>
      </section>
      <div className="interestGrid">
        {placeholders.map(([title, text]) => <article className="interestCard card" key={title}><strong>{title}</strong><p>{text}</p><button className="chip" type="button">Coming soon</button></article>)}
      </div>
    </div>
  );
}

function BusAlarmScreen({ favorites = [], nearestBoard = [], walkingSpeedMpm, setWalkingSpeedMpm, onBack }) {
  const [selectedKey, setSelectedKey] = useState("");
  const [nextBusMinutes, setNextBusMinutes] = useState(20);
  const [extraMinutes, setExtraMinutes] = useState(0);
  const [manualDistance, setManualDistance] = useState(600);
  const [alarmMessage, setAlarmMessage] = useState("");

  const nearestDistance = Number(nearestBoard?.[0]?.distance_m);
  const distanceMeters = Number.isFinite(nearestDistance) ? nearestDistance : Number(manualDistance);
  const walkMinutes = Math.max(1, Math.ceil(distanceMeters / Math.max(35, Number(walkingSpeedMpm) || 75)));
  const bufferMinutes = 5 + Math.max(0, Number(extraMinutes) || 0);
  const alarmInMinutes = Math.max(0, Number(nextBusMinutes || 0) - walkMinutes - bufferMinutes);
  const selectedFavorite = favorites.find((f) => `${f.city}:${f.route_id}` === selectedKey) || null;

  function setAlarm() {
    const minutes = alarmInMinutes;
    const label = selectedFavorite?.nickname || selectedFavorite?.route_short_name || selectedFavorite?.route_id || "your bus";
    const text = `Leave for ${label}. Walk ${walkMinutes} min + ${bufferMinutes} min buffer.`;
    setAlarmMessage(`Alarm set for ${minutes} min from now. ${text}`);
    if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
    window.setTimeout(() => {
      if ("Notification" in window && Notification.permission === "granted") new Notification("VeloCY bus alarm", { body: text });
      else window.alert(`VeloCY bus alarm: ${text}`);
    }, minutes * 60 * 1000);
  }

  return (
    <div className="shell alarmShell">
      <AppBar title="Bus Alarm" left={<IconButton onClick={onBack} title="Back">←</IconButton>} right={null} />
      <section className="alarmHero card">
        <div className="sectionEyebrow">LEAVE-TIME CALCULATOR</div>
        <div className="heroTitle">Alarm = next bus − walk time − 5 min buffer</div>
        <div className="heroSubtitle">Default buffer is 5 minutes. Add extra time if you walk slowly, need to buy water, cross busy roads, or avoid last-second panic.</div>
      </section>
      <div className="alarmGrid">
        <Card className="alarmPanel">
          <label className="reportControl"><span>Route / favourite</span><select className="select" value={selectedKey} onChange={(e) => setSelectedKey(e.target.value)}><option value="">No route selected</option>{favorites.map((f) => <option key={`${f.city}:${f.route_id}`} value={`${f.city}:${f.route_id}`}>{f.nickname || f.route_short_name || f.route_id} • {f.city}</option>)}</select></label>
          <label className="reportControl"><span>Next bus leaves in minutes</span><input className="input" type="number" min="1" value={nextBusMinutes} onChange={(e) => setNextBusMinutes(e.target.value)} /></label>
          <label className="reportControl"><span>Distance to stop/metres</span><input className="input" type="number" min="20" value={Math.round(distanceMeters || 0)} onChange={(e) => setManualDistance(e.target.value)} /></label>
          <label className="reportControl"><span>Average walking speed/metres per minute</span><input className="input" type="number" min="35" max="120" value={walkingSpeedMpm} onChange={(e) => setWalkingSpeedMpm(Number(e.target.value) || 75)} /></label>
          <label className="reportControl"><span>Extra buffer minutes</span><input className="input" type="number" min="0" value={extraMinutes} onChange={(e) => setExtraMinutes(e.target.value)} /></label>
          <button className="btn" type="button" onClick={setAlarm}>Set alarm</button>
          {alarmMessage ? <div className="reportSuccess">{alarmMessage}</div> : null}
        </Card>
        <Card className="alarmPanel alarmResultPanel">
          <div><span>Walk time</span><strong>{walkMinutes} min</strong></div>
          <div><span>Default + extra buffer</span><strong>{bufferMinutes} min</strong></div>
          <div><span>Alarm in</span><strong>{alarmInMinutes} min</strong></div>
          <p className="muted">Browser alarms work while this page remains active. A production mobile wrapper should use native local notifications for alarms that survive app sleep or phone restart.</p>
        </Card>
      </div>
    </div>
  );
}

function ReportSupportScreen({
  city,
  cities,
  setCity,
  routes,
  stops,
  vehicles,
  reports,
  setReports,
  onBack,
  onOpenLive,
  onBrowseRoutes,
}) {
  const [issueType, setIssueType] = useState("delay");
  const [priority, setPriority] = useState("normal");
  const [routeId, setRouteId] = useState("");
  const [stopId, setStopId] = useState("");
  const [notes, setNotes] = useState("");
  const [contact, setContact] = useState("");
  const [includeSnapshot, setIncludeSnapshot] = useState(true);
  const [validation, setValidation] = useState("");
  const [submittedReportId, setSubmittedReportId] = useState("");

  const routeOptions = useMemo(() => {
    return (routes || []).slice(0, 160).map((route) => ({
      value: route.route_id,
      label: `${route.route_short_name || route.route_id} ${route.route_long_name || ""}`.trim(),
    }));
  }, [routes]);

  const stopOptions = useMemo(() => {
    return (stops || []).slice(0, 240).map((stop) => ({
      value: stop.stop_id || stop.id,
      label: stop.stop_name || stop.name || stop.stop_id || stop.id,
    }));
  }, [stops]);

  const selectedIssue = reportIssueTypes.find((item) => item.value === issueType) || reportIssueTypes[0];
  const recentReports = reports.slice(0, 6);

  function submitReport(event) {
    event.preventDefault();
    const cleanNotes = notes.trim();
    if (cleanNotes.length < 8) {
      setValidation("Add a short description with at least 8 characters so the report is useful later.");
      return;
    }

    const nowIso = new Date().toISOString();
    const payload = {
      id: `report_${Date.now()}`,
      created_at: nowIso,
      submission_mode: "local-only",
      status: "saved_on_device",
      issue_type: issueType,
      issue_label: reportTypeLabel(issueType),
      priority,
      city,
      route_id: routeId || null,
      stop_id: stopId || null,
      notes: cleanNotes,
      contact: contact.trim() || null,
      snapshot: includeSnapshot
        ? {
            city,
            route_count: routes.length,
            stop_count: stops.length,
            live_vehicle_count: vehicles.length,
            app_time: nowIso,
          }
        : null,
    };

    setReports((prev) => [payload, ...prev].slice(0, 80));
    setSubmittedReportId(payload.id);
    setValidation("");
    setNotes("");
    setContact("");
  }

  return (
    <div className="shell reportPhase6Shell">
      <AppBar
        title="Support"
        left={<button className="chip" type="button" onClick={onBack}>← Settings</button>}
        right={<span className="settingsVersionPill">Local only</span>}
      />
      <CityRail city={city} cities={cities} onSelectCity={setCity} />

      <section className="reportHeroPhase6 card">
        <div>
          <div className="sectionEyebrow">REPORT FLOW</div>
          <div className="heroTitle">Structured issue reporting</div>
          <div className="heroSubtitle">
            This screen intentionally saves reports locally. It does not pretend to contact a support team until a backend endpoint is defined.
          </div>
        </div>
        <div className="reportHeroStats">
          <div><span>Queue</span><strong>{reports.length}</strong><em>saved reports</em></div>
          <div><span>Mode</span><strong>Local</strong><em>browser storage</em></div>
          <div><span>Live context</span><strong>{vehicles.length}</strong><em>vehicles loaded</em></div>
        </div>
      </section>

      <div className="reportGridPhase6">
        <form className="reportFormPhase6 card" onSubmit={submitReport}>
          <div className="reportFormHeader">
            <div>
              <div className="h2">New report</div>
              <div className="muted">Capture the issue type, location context, and notes in a reusable data shape.</div>
            </div>
            <span className="reportModeBadge">Saved on device</span>
          </div>

          <div className="reportFieldBlock">
            <label className="settingsControlLabel">Issue type</label>
            <div className="reportTypeGrid">
              {reportIssueTypes.map((type) => (
                <button
                  key={type.value}
                  type="button"
                  className={`reportTypeCard ${issueType === type.value ? "active" : ""}`}
                  onClick={() => setIssueType(type.value)}
                >
                  <strong>{type.label}</strong>
                  <span>{type.hint}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="reportInlineGrid">
            <label className="reportControl">
              <span>City</span>
              <select className="select" value={city} onChange={(event) => setCity(event.target.value)}>
                {(cities.length ? cities : [{ id: city, name: city }]).map((c) => (
                  <option key={typeof c === "string" ? c : c.id} value={typeof c === "string" ? c : c.id}>
                    {typeof c === "string" ? c : c.label || c.name || c.id}
                  </option>
                ))}
              </select>
            </label>

            <label className="reportControl">
              <span>Priority</span>
              <select className="select" value={priority} onChange={(event) => setPriority(event.target.value)}>
                {reportPriorities.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
          </div>

          <div className="reportInlineGrid">
            <label className="reportControl">
              <span>Related route</span>
              <select className="select" value={routeId} onChange={(event) => setRouteId(event.target.value)}>
                <option value="">No specific route</option>
                {routeOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>

            <label className="reportControl">
              <span>Related stop</span>
              <select className="select" value={stopId} onChange={(event) => setStopId(event.target.value)}>
                <option value="">No specific stop</option>
                {stopOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
          </div>

          <label className="reportControl reportNotesControl">
            <span>What happened?</span>
            <textarea
              className="reportTextarea"
              placeholder={`Example for ${selectedIssue.label.toLowerCase()}: route, stop, time, direction, and what you expected.`}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={6}
            />
          </label>

          <label className="reportControl">
            <span>Optional contact note</span>
            <input
              className="input"
              value={contact}
              onChange={(event) => setContact(event.target.value)}
              placeholder="Phone/email/reference if you want to remember who reported it"
            />
          </label>

          <label className="settingsToggleRow reportSnapshotToggle">
            <span>
              <strong>Include app context snapshot</strong>
              <em>Stores city, route count, stop count, live vehicle count, and app timestamp with the report.</em>
            </span>
            <input type="checkbox" checked={includeSnapshot} onChange={(event) => setIncludeSnapshot(event.target.checked)} />
          </label>

          {validation ? <div className="reportValidation">{validation}</div> : null}
          {submittedReportId ? <div className="reportSuccess">Report saved locally as {submittedReportId}.</div> : null}

          <div className="reportActionRow">
            <button className="btn" type="submit">Save report locally</button>
            <button className="chip" type="button" onClick={onOpenLive}>Check live map</button>
            <button className="chip" type="button" onClick={onBrowseRoutes}>Browse routes</button>
          </div>
        </form>

        <aside className="reportQueuePhase6 card">
          <div className="reportFormHeader">
            <div>
              <div className="h2">Report queue</div>
              <div className="muted">Latest saved items from local storage.</div>
            </div>
            <span className="statusPillNeutral">{reports.length}</span>
          </div>

          {!recentReports.length ? (
            <div className="reportEmptyState">
              <div className="favoriteEmptyIcon">!</div>
              <div>
                <div className="h3">No reports saved</div>
                <div className="muted">Submit a test issue to verify the local queue and data structure.</div>
              </div>
            </div>
          ) : (
            <div className="reportQueueList">
              {recentReports.map((report) => (
                <div className="reportQueueItem" key={report.id || report.created_at}>
                  <div className="reportQueueTop">
                    <strong>{report.issue_label || reportTypeLabel(report.issue_type || report.type)}</strong>
                    <span className={`reportPriority reportPriority--${report.priority || "normal"}`}>{report.priority || "normal"}</span>
                  </div>
                  <div className="muted reportQueueNote">{report.notes || "No note supplied."}</div>
                  <div className="reportQueueMeta">
                    <span>{report.city || city}</span>
                    {report.route_id ? <span>Route {report.route_id}</span> : null}
                    {report.stop_id ? <span>Stop {report.stop_id}</span> : null}
                    <span>{formatReportDate(report.created_at)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function SettingsToggleRow({ title, description, checked, onChange }) {
  return (
    <label className="settingsToggleRow">
      <span>
        <strong>{title}</strong>
        <em>{description}</em>
      </span>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

function SettingsSegmented({ value, onChange, options, label }) {
  return (
    <div className="settingsSegmentBlock">
      <div className="settingsControlLabel">{label}</div>
      <div className="settingsSegmented">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={value === option.value ? "active" : ""}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function SettingsScreen({
  feedStatus,
  darkMode,
  setDarkMode,
  units,
  setUnits,
  reducedMotion,
  setReducedMotion,
  journeyPreference,
  setJourneyPreference,
  walkingSpeedMpm,
  setWalkingSpeedMpm,
  openAlarm,
  city,
  cities,
  setCity,
  stops,
  routes,
  vehicles,
  vehiclesUpdatedAt,
  reports,
  openSupport,
  clearReports,
  clearLastPlan,
  clearRecentStops,
  resetUiPreferences,
  accessibilityMode,
  setAccessibilityMode,
  largeTouchTargets,
  setLargeTouchTargets,
  voiceHintMode,
  setVoiceHintMode,
  showStopTimeline,
  setShowStopTimeline,
  getOffSoonMode,
  setGetOffSoonMode,
  locationPermission,
  userLocation,
  requestNearby,
}) {
  const feedCityCount = feedStatus?.cities?.length || cities?.length || 0;
  const feedUpdated = feedStatus?.generated_at || feedStatus?.updated_at || feedStatus?.updatedAt || null;

  return (
    <div className="shell settingsPhase5Shell">
      <AppBar title="Settings" left={null} right={<span className="settingsVersionPill">Release QA</span>} />
      <CityRail city={city} cities={cities} onSelectCity={setCity} />

      <section className="settingsHeroPhase5 card">
        <div>
          <div className="sectionEyebrow">APP CONTROL</div>
          <div className="heroTitle">Preferences and system status</div>
          <div className="heroSubtitle">The settings page is now a real control panel for appearance, support, local data, and feed health.</div>
        </div>
        <div className="settingsHeroGrid">
          <div><span>Active city</span><strong>{city}</strong></div>
          <div><span>Stops loaded</span><strong>{stops.length}</strong></div>
          <div><span>Routes loaded</span><strong>{routes.length}</strong></div>
          <div><span>Live vehicles</span><strong>{vehicles.length}</strong></div>
        </div>
      </section>

      <LocationAccessCard
        permission={locationPermission}
        currentLocation={userLocation}
        onRequestLocation={requestNearby}
      />

      <div className="settingsGridPhase5">
        <section className="settingsPanelPhase5 card">
          <div className="settingsPanelHeader">
            <div>
              <div className="h2">Appearance</div>
              <div className="muted">Stored locally and applied globally.</div>
            </div>
            <span className="settingsPanelIcon">◐</span>
          </div>

          <SettingsToggleRow
            title="Dark mode"
            description="Switch the VeloCY V4.5 shell and cards to a darker transit cockpit theme."
            checked={darkMode}
            onChange={setDarkMode}
          />

          <SettingsToggleRow
            title="Reduce motion"
            description="Minimize card hover, animated map-adjacent UI movement, and transition effects."
            checked={reducedMotion}
            onChange={setReducedMotion}
          />

          <SettingsSegmented
            label="Distance units"
            value={units}
            onChange={setUnits}
            options={[
              { value: "metric", label: "Metric" },
              { value: "imperial", label: "Imperial" },
            ]}
          />
        </section>

        <section className="settingsPanelPhase5 card">
          <div className="settingsPanelHeader">
            <div>
              <div className="h2">Journey behaviour</div>
              <div className="muted">Default planner logic used when choosing fastest, least changes, or one-bus-only routes.</div>
            </div>
            <span className="settingsPanelIcon">⇄</span>
          </div>
          <SettingsSegmented
            label="Default journey preference"
            value={journeyPreference}
            onChange={setJourneyPreference}
            options={[
              { value: "fastest", label: "Fastest" },
              { value: "fewest_transfers", label: "Least changes" },
              { value: "least_walking", label: "Least walking" },
              { value: "one_bus", label: "One bus" },
              { value: "multiple_buses", label: "Multiple" },
            ]}
          />
          <label className="reportControl">
            <span>Average walking speed / metres per minute</span>
            <input className="input" type="number" min="35" max="120" value={walkingSpeedMpm} onChange={(event) => setWalkingSpeedMpm(Number(event.target.value) || 75)} />
          </label>
          <button className="btn" type="button" onClick={openAlarm}>Open bus alarm</button>
        </section>

        <section className="settingsPanelPhase5 card passengerGuidancePanel">
          <div className="settingsPanelHeader">
            <div>
              <div className="h2">Passenger guidance</div>
              <div className="muted">Optional route-reading tools. Keep them off for a cleaner interface; enable them when you want extra confidence during the ride.</div>
            </div>
            <span className="settingsPanelIcon">🚏</span>
          </div>
          <SettingsToggleRow
            title="Stop-by-stop timeline"
            description="Show the full vertical list of stops inside route details, useful for checking every stop before boarding."
            checked={showStopTimeline}
            onChange={setShowStopTimeline}
          />
          <SettingsToggleRow
            title="Get off soon mode"
            description="Show an onboard helper that tells you how many stops remain and when to press the stop button."
            checked={getOffSoonMode}
            onChange={setGetOffSoonMode}
          />
        </section>

        <section className="settingsPanelPhase5 card accessibilitySettingsPanel">
          <div className="settingsPanelHeader">
            <div>
              <div className="h2">Accessibility mode</div>
              <div className="muted">Passenger-first defaults for mobility, vision, hearing, anxiety, and low-confidence journeys.</div>
            </div>
            <span className="settingsPanelIcon">♿</span>
          </div>
          <SettingsToggleRow
            title="Accessibility mode"
            description="Prefer clearer warnings, fewer rushed transfers, bigger safety margins, and calmer screens."
            checked={accessibilityMode}
            onChange={setAccessibilityMode}
          />
          <SettingsToggleRow
            title="Large touch targets"
            description="Increase button height and spacing for one-handed use, shaky hands, and bright outdoor screens."
            checked={largeTouchTargets}
            onChange={setLargeTouchTargets}
          />
          <SettingsToggleRow
            title="Voice-style hints"
            description="Prepare short instruction text that can later be connected to speech output."
            checked={voiceHintMode}
            onChange={setVoiceHintMode}
          />
          <div className="accessibilityChecklist">
            <span>Avoid long walking where possible</span>
            <span>Warn on wrong-side stop risk</span>
            <span>Highlight missed-bus recovery</span>
            <span>Keep panic mode one-screen simple</span>
          </div>
        </section>

        <section className="settingsPanelPhase5 card">
          <div className="settingsPanelHeader">
            <div>
              <div className="h2">Transit feed health</div>
              <div className="muted">Quick check of the local network data currently available to the UI.</div>
            </div>
            <span className="settingsPanelIcon">☊</span>
          </div>

          <div className="settingsStatusList">
            <div><span>Tracked cities</span><strong>{feedCityCount || "—"}</strong></div>
            <div><span>Live refresh</span><strong>{formatLastRefresh(vehiclesUpdatedAt)}</strong></div>
            <div><span>Feed timestamp</span><strong>{feedUpdated ? new Date(feedUpdated).toLocaleString() : "not provided"}</strong></div>
            <div><span>API base</span><strong>{API_BASE}</strong></div>
          </div>
        </section>

        <section className="settingsPanelPhase5 card supportSettingsPanel">
          <div className="settingsPanelHeader">
            <div>
              <div className="h2">Support and reports</div>
              <div className="muted">Create a structured issue report without implying remote submission.</div>
            </div>
            <span className="settingsPanelIcon">!</span>
          </div>

          <div className="supportSettingsSummary">
            <div><span>Stored reports</span><strong>{reports.length}</strong></div>
            <div><span>Submission mode</span><strong>Local queue</strong></div>
          </div>

          <div className="settingsStorageActions">
            <button className="btn supportPrimaryAction" type="button" onClick={openSupport}>Report an issue</button>
            <button className="chip" type="button" onClick={clearReports} disabled={!reports.length}>Clear report queue</button>
          </div>

          <p className="muted supportSettingsNote">
            Reports are saved on this device under <strong>velocy45:reports</strong>. A backend endpoint can be wired later without changing the form structure.
          </p>
        </section>

        <section className="settingsPanelPhase5 card">
          <div className="settingsPanelHeader">
            <div>
              <div className="h2">Local data</div>
              <div className="muted">Favorites, recent stops, itinerary cache, and preferences remain browser-local.</div>
            </div>
            <span className="settingsPanelIcon">▣</span>
          </div>

          <div className="settingsStorageActions">
            <button className="chip" type="button" onClick={clearLastPlan}>Clear last itinerary</button>
            <button className="chip" type="button" onClick={clearRecentStops}>Clear recent stops</button>
            <button className="chip chipDanger" type="button" onClick={resetUiPreferences}>Reset UI preferences</button>
          </div>

          <div className="settingsKeyList">
            <span>velocy45:favorites</span>
            <span>velocy45:recent-stops</span>
            <span>velocy45:reports</span>
            <span>velocy45:last_plan</span>
            <span>velocy45:ui_dark</span>
            <span>velocy45:ui_units</span>
            <span>velocy45:ui_reduce_motion</span>
          </div>
        </section>

        <section className="settingsPanelPhase5 card settingsAboutPanel">
          <div className="settingsPanelHeader">
            <div>
              <div className="h2">About VeloCY V4.5</div>
              <div className="muted">Mobile-first Cyprus transit explorer.</div>
            </div>
            <span className="settingsPanelIcon">🚌</span>
          </div>
          <p className="muted">
            Phase 7 finalizes the UI refresh as a release-candidate bundle: the active screens are redesigned, support is local-only and clearly labelled, legacy page modules are archived, and backend API behavior is still preserved.
          </p>
        </section>
      </div>
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState("home");
  const [darkMode, setDarkMode] = useState(() => {
    try {
      return localStorage.getItem("velocy45:ui_dark") === "true";
    } catch {
      return false;
    }
  });
  const [units, setUnits] = useState(() => {
    try {
      return localStorage.getItem("velocy45:ui_units") || "metric";
    } catch {
      return "metric";
    }
  });
  const [reducedMotion, setReducedMotion] = useState(() => {
    try {
      return localStorage.getItem("velocy45:ui_reduce_motion") === "true";
    } catch {
      return false;
    }
  });

  const [journeyPreference, setJourneyPreference] = useState(() => {
    try {
      return localStorage.getItem("velocy45:journey_preference") || "fastest";
    } catch {
      return "fastest";
    }
  });
  const [walkingSpeedMpm, setWalkingSpeedMpm] = useState(() => {
    try {
      return Number(localStorage.getItem("velocy45:walking_speed_mpm") || 75);
    } catch {
      return 75;
    }
  });
  const [maxWalkDistanceM, setMaxWalkDistanceM] = useState(() => {
    try {
      return Number(localStorage.getItem("velocy45:max_walk_distance_m") || 500);
    } catch {
      return 500;
    }
  });
  const [lockedRoute, setLockedRoute] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("velocy45:locked_route") || "null");
    } catch {
      return null;
    }
  });
  const [ultraLightMode, setUltraLightMode] = useState(() => {
    try {
      return localStorage.getItem("velocy45:ultra_light_mode") === "true";
    } catch {
      return false;
    }
  });
  const [accessibilityMode, setAccessibilityMode] = useState(() => {
    try {
      return localStorage.getItem("velocy45:accessibility_mode") === "true";
    } catch {
      return false;
    }
  });
  const [largeTouchTargets, setLargeTouchTargets] = useState(() => {
    try {
      return localStorage.getItem("velocy45:large_touch_targets") === "true";
    } catch {
      return false;
    }
  });
  const [voiceHintMode, setVoiceHintMode] = useState(() => {
    try {
      return localStorage.getItem("velocy45:voice_hints") === "true";
    } catch {
      return false;
    }
  });
  const [showStopTimeline, setShowStopTimeline] = useState(() => {
    try {
      return localStorage.getItem("velocy45:show_stop_timeline") === "true";
    } catch {
      return false;
    }
  });
  const [getOffSoonMode, setGetOffSoonMode] = useState(() => {
    try {
      return localStorage.getItem("velocy45:get_off_soon_mode") === "true";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? "dark" : "light";
    try {
      localStorage.setItem("velocy45:ui_dark", String(darkMode));
    } catch {}
  }, [darkMode]);

  useEffect(() => {
    document.documentElement.dataset.motion = reducedMotion ? "reduced" : "normal";
    try {
      localStorage.setItem("velocy45:ui_reduce_motion", String(reducedMotion));
    } catch {}
  }, [reducedMotion]);

  useEffect(() => {
    try {
      localStorage.setItem("velocy45:ui_units", units);
    } catch {}
  }, [units]);


  useEffect(() => {
    try {
      localStorage.setItem("velocy45:journey_preference", journeyPreference);
    } catch {}
  }, [journeyPreference]);

  useEffect(() => {
    try {
      localStorage.setItem("velocy45:walking_speed_mpm", String(walkingSpeedMpm));
    } catch {}
  }, [walkingSpeedMpm]);

  useEffect(() => {
    try {
      localStorage.setItem("velocy45:max_walk_distance_m", String(maxWalkDistanceM));
    } catch {}
  }, [maxWalkDistanceM]);

  useEffect(() => {
    try {
      localStorage.setItem("velocy45:rain_safe_mode", String(rainSafeMode));
      localStorage.setItem("velocy45:walk_wait_bias", String(walkWaitBias));
    } catch {}
  }, [rainSafeMode, walkWaitBias]);

  useEffect(() => {
    try {
      if (lockedRoute) localStorage.setItem("velocy45:locked_route", JSON.stringify(lockedRoute));
      else localStorage.removeItem("velocy45:locked_route");
      localStorage.setItem("velocy45:ultra_light_mode", String(ultraLightMode && !!lockedRoute));
    } catch {}
  }, [lockedRoute, ultraLightMode]);

  useEffect(() => {
    try {
      localStorage.setItem("velocy45:accessibility_mode", String(accessibilityMode));
      localStorage.setItem("velocy45:large_touch_targets", String(largeTouchTargets));
      localStorage.setItem("velocy45:voice_hints", String(voiceHintMode));
    } catch {}
  }, [accessibilityMode, largeTouchTargets, voiceHintMode]);

  useEffect(() => {
    try {
      localStorage.setItem("velocy45:show_stop_timeline", String(showStopTimeline));
      localStorage.setItem("velocy45:get_off_soon_mode", String(getOffSoonMode));
    } catch {}
  }, [showStopTimeline, getOffSoonMode]);

  // City + data
  const [cities, setCities] = useState([]);
  const [city, setCity] = useState("limassol");
  const [stops, setStops] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [networkStops, setNetworkStops] = useState([]);
  const [networkRoutes, setNetworkRoutes] = useState([]);
  const [nearestBoard, setNearestBoard] = useState([]);
  const [nearestLoading, setNearestLoading] = useState(false);
  const [nearestError, setNearestError] = useState("");
  const [userLocation, setUserLocation] = useState(null);
  const [locationPermission, setLocationPermission] = useState("unknown");
  const [selectedStop, setSelectedStop] = useState(null);
  const [selectedMapStop, setSelectedMapStop] = useState(null);
  const selectedStopMarkerRef = useRef(null);
  const [selectedMapStopDepartures, setSelectedMapStopDepartures] = useState([]);
  const [selectedMapStopLoading, setSelectedMapStopLoading] = useState(false);
  const [selectedMapStopError, setSelectedMapStopError] = useState("");
  const [stopDetailDepartures, setStopDetailDepartures] = useState([]);
  const [stopDetailLoading, setStopDetailLoading] = useState(false);
  const [stopDetailError, setStopDetailError] = useState("");
  const [boardingStop, setBoardingStop] = useState(null);

  useEffect(() => {
    let cancelled = false;
    let permissionStatus = null;
    const onChange = () => {
      if (permissionStatus) setLocationPermission(permissionStatus.state);
    };

    async function syncLocationPermission() {
      if (!navigator?.permissions?.query) {
        setLocationPermission("unknown");
        return;
      }
      try {
        permissionStatus = await navigator.permissions.query({ name: "geolocation" });
        if (cancelled) return;
        setLocationPermission(permissionStatus.state);
        permissionStatus.addEventListener?.("change", onChange);
      } catch {
        if (!cancelled) setLocationPermission("unknown");
      }
    }

    syncLocationPermission();
    return () => {
      cancelled = true;
      permissionStatus?.removeEventListener?.("change", onChange);
    };
  }, []);

  // Map data
  const [vehicles, setVehicles] = useState([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(true);
  const [vehiclesError, setVehiclesError] = useState("");
  const [vehiclesUpdatedAt, setVehiclesUpdatedAt] = useState(null);
  const [vehiclesRefreshing, setVehiclesRefreshing] = useState(false);
  const [selectedVehicleId, setSelectedVehicleId] = useState("");
  const [routeFilter, setRouteFilter] = useState(LIVE_ROUTE_FILTER_DEFAULT); // default set or one route_short_name/route_id
  const [lastViewedRoute, setLastViewedRoute] = useState(() => loadLastRoute());

  // Home stack
  const [homeView, setHomeView] = useState("home"); // home | planner

  // Routes stack
  const [routesView, setRoutesView] = useState("list"); // list | detail
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [selectedGuide, setSelectedGuide] = useState(null);

  // Planner state
  const [fromStop, setFromStop] = useState("");
  const [toStop, setToStop] = useState("");
  const [fromQuery, setFromQuery] = useState("");
  const [toQuery, setToQuery] = useState("");
  const [recentStops, setRecentStops] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("velocy45:recent-stops") || "[]");
    } catch {
      return [];
    }
  });
  const [arrivalBy, setArrivalBy] = useState(() => {
    const d = new Date();
    d.setMinutes(d.getMinutes() + 30);
    return d.toISOString().slice(0, 16);
  });
  const [plan, setPlan] = useState(null);
  const [activeJourneyPlan, setActiveJourneyPlan] = useState(() => {
    try { return JSON.parse(localStorage.getItem("velocy45:active_journey") || "null"); } catch { return null; }
  });
  const [routeStops, setRouteStops] = useState([]);
  const [routeShapePoints, setRouteShapePoints] = useState([]);
  const [routeStopsLoading, setRouteStopsLoading] = useState(false);
  const [routeTimetable, setRouteTimetable] = useState([]);
  const [routeTimetableLoading, setRouteTimetableLoading] = useState(false);
  const [feedStatus, setFeedStatus] = useState(null);
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [error, setError] = useState("");

  // Favorites (routes only for now)
  const [favorites, setFavorites] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("velocy45:favorites") || "[]");
    } catch {
      return [];
    }
  });

  const [reports, setReports] = useState(() => loadStoredReports());
  const [tripPresets, setTripPresets] = useState(() => loadStoredTripPresets().map(normalizeTripPreset).filter(Boolean));

  const favoritesSet = useMemo(() => new Set(favorites.map((f) => `${f.city}:${f.route_id}`)), [favorites]);
  const defaultLiveRouteLabels = useMemo(
    () => defaultLiveLabelsForCity(city, favorites, lastViewedRoute),
    [city, favorites, lastViewedRoute]
  );
  const sortedTripPresets = useMemo(() => {
    return [...tripPresets].sort((a, b) => {
      const at = new Date(a.updatedAt || 0).getTime();
      const bt = new Date(b.updatedAt || 0).getTime();
      return bt - at;
    });
  }, [tripPresets]);

  useEffect(() => {
    try {
      localStorage.setItem("velocy45:favorites", JSON.stringify(favorites));
    } catch {}
  }, [favorites]);

  useEffect(() => {
    try {
      localStorage.setItem(REPORT_STORAGE_KEY, JSON.stringify(reports));
    } catch {}
  }, [reports]);

  useEffect(() => {
    try {
      localStorage.setItem(TRIP_PRESETS_STORAGE_KEY, JSON.stringify(tripPresets));
    } catch {}
  }, [tripPresets]);

  useEffect(() => {
    try {
      localStorage.setItem("velocy45:recent-stops", JSON.stringify(recentStops));
    } catch {}
  }, [recentStops]);

  useEffect(() => {
    try {
      if (activeJourneyPlan) localStorage.setItem("velocy45:active_journey", JSON.stringify(activeJourneyPlan));
      else localStorage.removeItem("velocy45:active_journey");
    } catch {}
  }, [activeJourneyPlan]);

  // Load cities
  useEffect(() => {
    fetchJSON(`${API_BASE}/cities`)
      .then((d) => setCities(d?.cities || d || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchJSON(`${API_BASE}/stops`).catch(() => []), fetchJSON(`${API_BASE}/routes`).catch(() => [])])
      .then(([allStopsPayload, allRoutesPayload]) => {
        if (cancelled) return;
        setNetworkStops(Array.isArray(allStopsPayload) ? allStopsPayload : allStopsPayload?.stops || []);
        setNetworkRoutes(Array.isArray(allRoutesPayload) ? allRoutesPayload : allRoutesPayload?.routes || []);
      })
      .catch(() => {
        if (!cancelled) {
          setNetworkStops([]);
          setNetworkRoutes([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    fetchJSON(`${API_BASE}/feed-status`).then(setFeedStatus).catch(() => {});
  }, []);

  // Load city stops + routes
  useEffect(() => {
    setError("");
    Promise.all([fetchJSON(`${API_BASE}/${city}/stops`).catch(() => []), fetchJSON(`${API_BASE}/${city}/routes`).catch(() => [])])
      .then(([st, rt]) => {
        setStops(Array.isArray(st) ? st : st?.stops || []);
        setRoutes(Array.isArray(rt) ? rt : rt?.routes || []);
      })
      .catch((e) => setError(e.message || "Failed to load data"));
  }, [city]);

  const loadVehicles = useCallback(async () => {
    setVehiclesRefreshing(true);
    try {
      const params = new URLSearchParams();
      if (routeFilter === LIVE_ROUTE_FILTER_DEFAULT) {
        params.set("route_labels", defaultLiveRouteLabels.length ? defaultLiveRouteLabels.join(",") : LIVE_ROUTE_FILTER_NONE);
      } else {
        params.set("route_labels", routeFilter || LIVE_ROUTE_FILTER_NONE);
      }
      const query = params.toString();
      const v = await fetchJSON(`${API_BASE}/vehicles${query ? `?${query}` : ""}`);
      setVehicles(Array.isArray(v) ? v : v?.vehicles || []);
      setVehiclesUpdatedAt(new Date().toISOString());
      setVehiclesError("");
    } catch (e) {
      setVehiclesError(e.message || "Could not load live vehicles");
    } finally {
      setVehiclesLoading(false);
      setVehiclesRefreshing(false);
    }
  }, [routeFilter, defaultLiveRouteLabels]);

  // Poll vehicles
  useEffect(() => {
    loadVehicles();
    const id = setInterval(loadVehicles, 8000);
    return () => clearInterval(id);
  }, [loadVehicles]);

  useEffect(() => {
    setSelectedVehicleId("");
  }, [city, routeFilter]);

  useEffect(() => {
    setRouteFilter(LIVE_ROUTE_FILTER_DEFAULT);
  }, [city]);

  // Leaflet icon fix
  useEffect(() => {
    delete L.Icon.Default.prototype._getIconUrl;
    L.Icon.Default.mergeOptions({
      iconRetinaUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png",
      iconUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png",
      shadowUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png",
    });
  }, []);

  const routeColors = useMemo(() => {
    const m = new Map();
    for (const r of routes) {
      const c = safeHex(r.route_color) || safeHex(r.color) || null;
      if (c) m.set(r.route_id, c);
    }
    return m;
  }, [routes]);

  const kpis = useMemo(() => ({ city, stops: stops.length, routes: routes.length }), [city, stops, routes]);

  const routesSorted = useMemo(() => {
    const copy = [...routes];
    copy.sort((a, b) => String(a.route_short_name || a.route_id).localeCompare(String(b.route_short_name || b.route_id), undefined, { numeric: true }));
    return copy;
  }, [routes]);

  const allStops = useMemo(() => (networkStops.length ? networkStops : stops), [networkStops, stops]);
  const allRoutes = useMemo(() => (networkRoutes.length ? networkRoutes : routes), [networkRoutes, routes]);

  const routeChipList = useMemo(() => {
    // Deduplicate rider-facing line numbers for the map filter.
    // GTFS may contain multiple route records for opposite directions or branch patterns
    // that share the same public short name; users should only see each line once here.
    const grouped = new Map();
    for (const r of routesSorted) {
      const label = (r.route_short_name || r.route_id || "").toString().trim();
      if (!label) continue;
      if (!grouped.has(label)) {
        grouped.set(label, {
          id: label,
          value: r.route_id,
          label,
          readableName: routeReadableName(r),
          color: routeColors.get(r.route_id) || hashColor(label),
          routeIds: [r.route_id],
        });
      } else {
        const existing = grouped.get(label);
        existing.routeIds.push(r.route_id);
        if (!existing.value) existing.value = r.route_id;
        if (!existing.readableName || existing.readableName === `Route ${label}`) existing.readableName = routeReadableName(r);
        if (!existing.color) existing.color = routeColors.get(r.route_id) || hashColor(label);
      }
    }
    return Array.from(grouped.values()).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  }, [routesSorted, routeColors]);

  const selectedRouteForFilter = useMemo(() => {
    if (!routeFilter || routeFilter === LIVE_ROUTE_FILTER_DEFAULT) return null;
    return (
      allRoutes.find((route) => routePublicLabel(route) === routeFilter || String(route.route_id) === String(routeFilter))
      || routesSorted.find((route) => routePublicLabel(route) === routeFilter || String(route.route_id) === String(routeFilter))
      || null
    );
  }, [allRoutes, routesSorted, routeFilter]);

  const filteredVehicles = useMemo(() => {
    if (routeFilter === LIVE_ROUTE_FILTER_DEFAULT) return vehicles;
    const rf = String(routeFilter);
    const selectedLabel = selectedRouteForFilter ? routePublicLabel(selectedRouteForFilter) : "";
    return vehicles.filter((v) => {
      const cand = String(v.route_short_name ?? v.route ?? v.route_id ?? v.routeId ?? v.route_label ?? "");
      return cand === rf || (selectedLabel && cand === selectedLabel);
    });
  }, [vehicles, routeFilter, selectedRouteForFilter]);

  async function fetchStopDepartures(stop) {
    const departures = await fetchJSON(
      `${API_BASE}/departures/${encodeURIComponent(stop.stop_id)}?city=${encodeURIComponent(city)}&max_results=12&window_minutes=180`
    );
    return Array.isArray(departures) ? departures : [];
  }

  useEffect(() => {
    let cancelled = false;
    const stopId = selectedMapStop?.stop_id;

    if (!stopId) {
      setSelectedMapStopDepartures([]);
      setSelectedMapStopLoading(false);
      setSelectedMapStopError("");
      return () => {
        cancelled = true;
      };
    }

    setSelectedMapStopLoading(true);
    setSelectedMapStopError("");
    if (Array.isArray(selectedMapStop.departures)) {
      setSelectedMapStopDepartures(selectedMapStop.departures);
    }

    (async () => {
      try {
        const departures = await fetchStopDepartures(selectedMapStop);
        if (!cancelled && selectedMapStop?.stop_id === stopId) {
          setSelectedMapStopDepartures(departures);
        }
      } catch (e) {
        if (!cancelled && selectedMapStop?.stop_id === stopId) {
          setSelectedMapStopDepartures([]);
          setSelectedMapStopError(e.message || "Could not load stop departures");
        }
      } finally {
        if (!cancelled && selectedMapStop?.stop_id === stopId) {
          setSelectedMapStopLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [city, selectedMapStop?.stop_id]);

  async function loadNearestBoard(coords, stopSource = allStops) {
    setNearestLoading(true);
    setNearestError("");
    try {
      const candidates = (stopSource || [])
        .map((s) => {
          const lat = Number(s.stop_lat ?? s.lat);
          const lon = Number(s.stop_lon ?? s.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
          return {
            stop_id: s.stop_id || s.id,
            stop_name: s.stop_name || s.name,
            stop_lat: lat,
            stop_lon: lon,
            distance_m: haversineMeters(coords.lat, coords.lon, lat, lon),
          };
        })
        .filter(Boolean)
        .sort((a, b) => a.distance_m - b.distance_m)
        .slice(0, 3);

      const enriched = await Promise.all(
        candidates.map(async (stop) => {
          try {
            const departures = await fetchJSON(
              `${API_BASE}/departures/${encodeURIComponent(stop.stop_id)}?city=${encodeURIComponent(city)}&max_results=4&window_minutes=120`
            );
            return { ...stop, departures: Array.isArray(departures) ? departures : [] };
          } catch {
            return { ...stop, departures: [] };
          }
        })
      );

      setNearestBoard(enriched);
    } catch (e) {
      setNearestError(e.message || "Could not load nearby buses");
      setNearestBoard([]);
    } finally {
      setNearestLoading(false);
    }
  }

  async function openStopDetail(stop) {
    setSelectedStop(stop);
    setStopDetailError("");
    setStopDetailDepartures(Array.isArray(stop?.departures) ? stop.departures : []);
    setStopDetailLoading(true);
    try {
      const departures = await fetchStopDepartures(stop);
      setStopDetailDepartures(departures);
    } catch (e) {
      setStopDetailError(e.message || "Could not load full stop board");
    } finally {
      setStopDetailLoading(false);
    }
  }

  function closeStopDetail() {
    setSelectedStop(null);
    setStopDetailDepartures([]);
    setStopDetailLoading(false);
    setStopDetailError("");
  }

  function openMapAtStop(stop) {
    const lat = Number(stop?.stop_lat ?? stop?.lat);
    const lon = Number(stop?.stop_lon ?? stop?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      setTab("map");
      return;
    }
    setSelectedMapStop({
      stop_id: stop.stop_id || stop.id,
      stop_name: stop.stop_name || stop.name || "Selected stop",
      lat,
      lon,
      distance_m: stop.distance_m,
    });
    setTab("map");
  }

  async function openRouteFromDeparture(dep) {
    const found = allRoutes.find((r) => r.route_id === dep.route_id || r.route_short_name === dep.route_short_name || routePublicLabel(r) === dep.route_short_name);
    const route = found || {
      route_id: dep.route_id,
      route_short_name: dep.route_short_name,
      route_long_name: dep.route_name,
    };
    setTab("routes");
    await openRoute(route);
    closeStopDetail();
  }

  function requestNearby() {
    setNearestError("");
    setNearestLoading(true);
    requestCurrentLocation()
      .then((coords) => {
        setLocationPermission("granted");
        setUserLocation(coords);
        loadNearestBoard(coords);
      })
      .catch((error) => {
        setNearestLoading(false);
        if (/permission/i.test(error.message || "")) setLocationPermission("denied");
        setNearestError(error.message || "Could not read your location.");
      });
  }


  useEffect(() => {
    if (userLocation && allStops.length) {
      loadNearestBoard(userLocation);
    }
  }, [city, allStops]);

  function rememberStop(stopId) {
    const found = allStops.find((s) => (s.stop_id || s.id) === stopId) || stops.find((s) => s.stop_id === stopId);
    if (!found) return;
    const entry = { stop_id: found.stop_id, stop_name: found.stop_name || found.name || found.stop_id };
    setRecentStops((prev) => [entry, ...prev.filter((x) => x.stop_id !== entry.stop_id)].slice(0, 6));
  }

  async function useNearestAsOrigin() {
    setError("");
    requestCurrentLocation()
      .then(async (coords) => {
        setLocationPermission("granted");
        const { lat, lon } = coords;
        setUserLocation({ lat, lon });
        try {
          const nearest = (allStops || [])
            .map((stop) => {
              const latValue = Number(stop.stop_lat ?? stop.lat);
              const lonValue = Number(stop.stop_lon ?? stop.lon);
              if (!Number.isFinite(latValue) || !Number.isFinite(lonValue)) return null;
              return {
                id: stop.stop_id || stop.id,
                name: stop.stop_name || stop.name || stop.stop_id || stop.id,
                stop_id: stop.stop_id || stop.id,
                stop_name: stop.stop_name || stop.name || stop.stop_id || stop.id,
                stop_lat: latValue,
                stop_lon: lonValue,
                distance_m: haversineMeters(lat, lon, latValue, lonValue),
              };
            })
            .filter(Boolean)
            .sort((a, b) => a.distance_m - b.distance_m)[0] || null;
          const first = nearest;
          if (!first) {
            setError("No nearby stop was found within walking range.");
            return;
          }
          setFromStop(first.id || first.stop_id);
          setFromQuery(first.name || first.stop_name || first.id || first.stop_id);
          rememberStop(first.id || first.stop_id);
        } catch (e) {
          setError(e.message || "Could not detect nearest stop.");
        }
      })
      .catch((error) => {
        if (/permission/i.test(error.message || "")) setLocationPermission("denied");
        setError(error.message || "Could not read your location.");
      });
  }

  function swapPlannerStops() {
    const nextFromStop = toStop;
    const nextToStop = fromStop;
    const nextFromQuery = toQuery;
    const nextToQuery = fromQuery;
    setFromStop(nextFromStop);
    setToStop(nextToStop);
    setFromQuery(nextFromQuery);
    setToQuery(nextToQuery);
  }

  async function runPlan(arrivalOverride = null, includeWalkingOverride = true, preferenceOverride = journeyPreference, searchModeOverride = "next_bus") {

    setError("");
    setLoadingPlan(true);
    setPlan(null);
    try {
      const payload = {
        city,
        from_stop_id: fromStop,
        to_stop_id: toStop,
        arrival_by: arrivalOverride || arrivalBy,
        include_walking: includeWalkingOverride,
        preference: preferenceOverride,
        search_mode: searchModeOverride,
        max_walk_distance_m: maxWalkDistanceM,
      };
      const res = await fetchJSON(`${API_BASE}/plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      rememberStop(fromStop);
      rememberStop(toStop);
      setPlan(res);
      try {
        localStorage.setItem("velocy45:last_plan", JSON.stringify(res));
      } catch {}
    } catch (e) {
      setError(e.message || "Planning failed");
    } finally {
      setLoadingPlan(false);
    }
  }

  function rememberLastRoute(c, route) {
    const entry = {
      city: c,
      route_id: route?.route_id,
      route_short_name: route?.route_short_name,
      route_long_name: route?.route_long_name,
      label: routePublicLabel(route),
      readable_name: routeReadableName(route),
      updated_at: new Date().toISOString(),
    };
    setLastViewedRoute(entry);
    try {
      localStorage.setItem(LAST_ROUTE_STORAGE_KEY, JSON.stringify(entry));
    } catch {}
  }

  function toggleFavorite(c, route) {
    const key = `${c}:${route.route_id}`;
    if (favoritesSet.has(key)) {
      setFavorites((prev) => prev.filter((x) => !(x.city === c && x.route_id === route.route_id)));
    } else {
      setFavorites((prev) => [
        ...prev,
        {
          city: c,
          route_id: route.route_id,
          route_short_name: route.route_short_name,
          route_long_name: route.route_long_name,
          route_readable_name: routeReadableName(route),
        },
      ]);
    }
  }

  async function openRoute(route, cityOverride = city) {
    rememberLastRoute(cityOverride, route);
    setSelectedRoute(route);
    setRoutesView("detail");
    setRouteStops([]);
    setRouteShapePoints([]);
    setRouteTimetable([]);
    setRouteStopsLoading(true);
    setRouteTimetableLoading(true);
    try {
      const res = await fetchJSON(`${API_BASE}/${cityOverride}/route-stops?route_id=${encodeURIComponent(route.route_id)}`);
      setRouteStops(res?.stops || []);
      setRouteShapePoints(Array.isArray(res?.shape_points) ? res.shape_points : []);
      setRouteTimetable(res?.timetable || []);
      return true;
    } catch {
      setRouteStops([]);
      setRouteShapePoints([]);
      setRouteTimetable([]);
      return false;
    } finally {
      setRouteStopsLoading(false);
      setRouteTimetableLoading(false);
    }
  }

  async function openRouteAcrossCities(route) {
    if (!route?.route_id) return;
    const cityOrder = [city, ...CITY_RAIL_ORDER.filter((id) => id !== city), ...(cities || []).map((entry) => String(entry?.id || "")).filter(Boolean)];
    const uniqueCityOrder = Array.from(new Set(cityOrder.filter(Boolean)));
    for (const candidateCity of uniqueCityOrder) {
      try {
        const opened = await openRoute(route, candidateCity);
        if (opened) return;
      } catch {
        continue;
      }
    }
    await openRoute(route, city);
  }

  function goMapWithRoute(route) {
    // Prefer route_id so same-number routes in different cities do not collide.
    rememberLastRoute(city, route);
    const rf = route?.route_id || routePublicLabel(route);
    setRouteFilter(rf || LIVE_ROUTE_FILTER_DEFAULT);
    setTab("map");
  }

  function openRouteFromFavorite(f) {
    // try to locate the route in current routes list; if favorite city differs, switch city first
    if (f.city !== city) setCity(f.city);
    const found = allRoutes.find((r) => r.route_id === f.route_id) || routes.find((r) => r.route_id === f.route_id) || { route_id: f.route_id, route_short_name: f.route_short_name, route_long_name: f.route_long_name };
    setTab("routes");
    openRoute(found, f.city);
  }

  async function openRouteFromPlanLeg(leg) {
    const found = allRoutes.find((r) => r.route_id === leg.route_id)
      || routes.find((r) => r.route_id === leg.route_id)
      || allRoutes.find((r) => routePublicLabel(r) === leg.route_name)
      || routes.find((r) => routePublicLabel(r) === leg.route_name);
    const route = found || {
      route_id: leg.route_id,
      route_short_name: leg.route_name,
      route_long_name: leg.route_name,
    };
    setTab("routes");
    await openRouteAcrossCities(route);
  }

  function applyTripPreset(preset) {
    if (!preset) return;
    if (preset.city && preset.city !== city) setCity(preset.city);
    if (preset.fromStop) setFromStop(preset.fromStop);
    if (preset.toStop) setToStop(preset.toStop);
    if (preset.fromQuery) setFromQuery(preset.fromQuery);
    else if (preset.fromStop) setFromQuery(preset.fromStop);
    if (preset.toQuery) setToQuery(preset.toQuery);
    else if (preset.toStop) setToQuery(preset.toStop);
    setHomeView("planner");
    setTab("home");
  }

  function saveCurrentTripPreset() {
    if (!fromStop || !toStop) return;
    const suggested = formatPresetRoute({
      fromQuery: fromQuery || selectedStop?.stop_name || fromStop,
      toQuery: toQuery || selectedMapStop?.stop_name || toStop,
    });
    const rawName = window.prompt("Name this trip preset", suggested);
    if (rawName === null) return;
    const name = rawName.trim() || suggested;
    const nextPreset = normalizeTripPreset({
      id: `${city}:${fromStop}:${toStop}:${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      name,
      city,
      fromStop,
      toStop,
      fromQuery: fromQuery || selectedStop?.stop_name || fromStop,
      toQuery: toQuery || selectedMapStop?.stop_name || toStop,
      updatedAt: new Date().toISOString(),
    });
    if (!nextPreset) return;
    setTripPresets((prev) => {
      const filtered = prev.filter((preset) => !(preset.city === nextPreset.city && preset.fromStop === nextPreset.fromStop && preset.toStop === nextPreset.toStop && preset.name === nextPreset.name));
      return [nextPreset, ...filtered].slice(0, 12);
    });
  }

  function deleteTripPreset(preset) {
    setTripPresets((prev) => prev.filter((item) => item.id !== preset.id));
  }

  function viewPlanLegOnMap(leg) {
    setRouteFilter(LIVE_ROUTE_FILTER_DEFAULT);
    openMapAtStop({
      stop_id: leg.from_stop?.id,
      stop_name: leg.from_stop?.name,
      stop_lat: leg.from_stop?.lat,
      stop_lon: leg.from_stop?.lon,
    });
  }

  function showLiveFromFavorite(favorite) {
    if (favorite.city && favorite.city !== city) setCity(favorite.city);
    setRouteFilter(favorite.route_id || favorite.route_short_name || "ALL");
    setTab("map");
  }


  function renameFavorite(favorite) {
    const current = favorite.nickname || favorite.route_short_name || favorite.route_id || "";
    const next = window.prompt("Rename this saved bus/route", current);
    if (next === null) return;
    const clean = next.trim();
    setFavorites((prev) => prev.map((item) => (
      item.city === favorite.city && item.route_id === favorite.route_id
        ? { ...item, nickname: clean || undefined }
        : item
    )));
  }

  async function shareRoute(route) {
    const result = await shareTextPayload({ title: "VeloCY route", text: routeShareText(route, city) });
    if (result) window.alert(result);
  }

  async function sharePlan(planPayload) {
    const result = await shareTextPayload({ title: "VeloCY trip plan", text: planShareText(planPayload) });
    if (result) window.alert(result);
  }

  async function shareFollow(payload = {}) {
    const text = buildFollowShareText({
      route: payload.route || selectedRoute || lockedRoute,
      plan: payload.plan || plan,
      stop: payload.stop || selectedStop || selectedMapStop,
      vehicle: payload.vehicle || null,
      city,
    });
    const result = await shareTextPayload({ title: "VeloCY follow card", text });
    if (result) window.alert(result);
  }

  function startJourney(itinerary = null) {
    const chosen = itinerary ? { ...plan, alternatives: [itinerary], legs: itinerary.legs } : plan;
    setActiveJourneyPlan(chosen || plan);
    setTab("journey");
  }

  function lockRoute(route, cityOverride = city) {
    const entry = {
      city: cityOverride,
      route_id: route?.route_id,
      route_short_name: route?.route_short_name || route?.label || route?.route_id,
      route_long_name: route?.route_long_name || route?.route_desc || route?.name || "Locked route",
      route_readable_name: routeReadableName(route),
      label: routePublicLabel(route) || route?.label || route?.route_id,
      locked_at: new Date().toISOString(),
    };
    setLockedRoute(entry);
    setRouteFilter(entry.route_id || entry.label || entry.route_short_name || LIVE_ROUTE_FILTER_DEFAULT);
    setUltraLightMode(true);
  }

  function useHomeDestination(item) {
    const stop = item?.stop;
    if (stop) {
      setToStop(stop.stop_id || stop.id);
      setToQuery(item.label || stop.stop_name || stop.name || stop.stop_id || stop.id);
    } else if (item?.label) {
      setToQuery(item.label);
    }
    setHomeView("planner");
    setTab("home");
  }

  function openGuide(guide) {
    setSelectedGuide(guide);
    setHomeView("guide");
    setTab("home");
  }

  function closeGuide() {
    setSelectedGuide(null);
    setHomeView("home");
  }

  function clearLastPlan() {
    try {
      localStorage.removeItem("velocy45:last_plan");
    } catch {}
    setPlan(null);
  }

  function clearRecentStops() {
    try {
      localStorage.removeItem("velocy45:recent-stops");
    } catch {}
    setRecentStops([]);
  }

  function resetUiPreferences() {
    setDarkMode(false);
    setUnits("metric");
    setReducedMotion(false);
    setAccessibilityMode(false);
    setLargeTouchTargets(false);
    setVoiceHintMode(false);
    setShowStopTimeline(false);
    setGetOffSoonMode(false);
  }

  function clearReports() {
    setReports([]);
    try {
      localStorage.removeItem(REPORT_STORAGE_KEY);
    } catch {}
  }

  // Map center
  const defaultCenter = useMemo(() => [34.707, 33.022], []);

  if (ultraLightMode && lockedRoute) {
    return (
      <LockedRouteScreen
        lockedRoute={lockedRoute}
        city={lockedRoute.city || city}
        vehicles={vehicles}
        stops={stops}
        defaultCenter={defaultCenter}
        onUnlock={() => { setUltraLightMode(false); setLockedRoute(null); }}
        onShowFull={() => { setUltraLightMode(false); setTab("map"); }}
        onShareFollow={shareFollow}
      />
    );
  }

  return (
    <div className={`app ${accessibilityMode ? "accessibilityMode" : ""} ${largeTouchTargets ? "largeTouchTargets" : ""} ${voiceHintMode ? "voiceHintMode" : ""}`}>
      {/* HOME stack */}
      {tab === "home" && homeView === "home" && (
        <HomeScreen
          city={city}
          cities={cities}
          setCity={setCity}
          onAccountClick={() => setTab("settings")}
          tripPresets={sortedTripPresets}
          onUseTripPreset={applyTripPreset}
          kpis={kpis}
          goPlanner={() => setHomeView("planner")}
          goRoutes={() => setTab("routes")}
          goMap={() => { setSelectedMapStop(null); setTab("map"); }}
          goFavorites={() => setTab("favorites")}
          goAlarm={() => setTab("alarm")}
          goPanic={() => { requestNearby(); setTab("panic"); }}
          nearestBoard={nearestBoard}
          nearestLoading={nearestLoading}
          nearestError={nearestError}
          requestNearby={requestNearby}
          locationPermission={locationPermission}
          userLocation={userLocation}
          openStopDetail={openStopDetail}
          stops={stops}
          allStops={allStops}
          routes={routesSorted}
          allRoutes={allRoutes}
          favorites={favorites}
          vehicles={vehicles}
          fromQuery={fromQuery}
          toQuery={toQuery}
          defaultCenter={defaultCenter}
          onOpenGuide={openGuide}
          onOpenFavorite={showLiveFromFavorite}
          onOpenRoute={goMapWithRoute}
          onUseDestination={useHomeDestination}
        />
      )}
      {tab === "home" && homeView === "guide" && selectedGuide && (
        <GuideDetailScreen
          guide={selectedGuide}
          cityLabel={cityLabelForId(city, cities)}
          onBack={closeGuide}
          onPlanTrip={(guide) => {
            if (guide?.nearestStop) {
              setToStop(guide.nearestStop.stop_id || guide.nearestStop.id);
              setToQuery(guide.nearestStop.stop_name || guide.title);
            } else {
              setToQuery(guide.title);
            }
            setHomeView("planner");
          }}
          onMap={() => {
            setSelectedMapStop(selectedGuide.nearestStop || null);
            setTab("map");
          }}
          onExplore={() => {
            setHomeView("home");
            setTab("routes");
          }}
        />
      )}
      {tab === "home" && homeView === "planner" && (
        <PlannerScreen
          city={city}
          cities={cities}
          setCity={setCity}
          tripPresets={sortedTripPresets}
          onUseTripPreset={applyTripPreset}
          onSaveTripPreset={saveCurrentTripPreset}
          onDeleteTripPreset={deleteTripPreset}
          stops={stops}
          allStops={allStops}
          vehicles={vehicles}
          defaultCenter={defaultCenter}
          runPlan={runPlan}
          plan={plan}
          error={error}
          loadingPlan={loadingPlan}
          fromStop={fromStop}
          toStop={toStop}
          setFromStop={setFromStop}
          setToStop={setToStop}
          fromQuery={fromQuery}
          toQuery={toQuery}
          setFromQuery={setFromQuery}
          setToQuery={setToQuery}
          arrivalBy={arrivalBy}
          setArrivalBy={setArrivalBy}
          onUseNearestFrom={useNearestAsOrigin}
          onSwapStops={swapPlannerStops}
          recentStops={recentStops}
          journeyPreference={journeyPreference}
          setJourneyPreference={setJourneyPreference}
          walkingSpeedMpm={walkingSpeedMpm}
          maxWalkDistanceM={maxWalkDistanceM}
          setMaxWalkDistanceM={setMaxWalkDistanceM}
          onBack={() => setHomeView("home")}
          onOpenRouteFromPlan={openRouteFromPlanLeg}
          onViewMapFromPlan={viewPlanLegOnMap}
          onSharePlan={sharePlan}
          onShareFollow={shareFollow}
          onPanic={() => { requestNearby(); setTab("panic"); }}
          onStartJourney={startJourney}
          accessibilityMode={accessibilityMode}
        />
      )}

      {/* ROUTES stack */}
      {tab === "routes" && routesView === "list" && (
        <RoutesListScreen
          city={city}
          cities={cities}
          setCity={(c) => {
            setCity(c);
            setRoutesView("list");
            setSelectedRoute(null);
          }}
          routes={routesSorted}
          routeColors={routeColors}
          favoritesSet={favoritesSet}
          onToggleFav={toggleFavorite}
          onOpenRoute={openRoute}
          onOpenMapRoute={goMapWithRoute}
        />
      )}
      {tab === "routes" && routesView === "detail" && selectedRoute && (
        <RouteDetailScreen
          city={city}
          cities={cities}
          setCity={setCity}
          route={selectedRoute}
          color={routeColors.get(selectedRoute.route_id) || hashColor(selectedRoute.route_short_name || selectedRoute.route_id)}
          isFav={favoritesSet.has(`${city}:${selectedRoute.route_id}`)}
          onToggleFav={() => toggleFavorite(city, selectedRoute)}
          onBack={() => setRoutesView("list")}
          goMapWithRoute={() => goMapWithRoute(selectedRoute)}
          onShareRoute={shareRoute}
          onShareFollow={shareFollow}
          onLockRoute={(route) => lockRoute(route)}
          routeStops={routeStops}
          routeShapePoints={routeShapePoints}
          routeStopsLoading={routeStopsLoading}
          routeTimetable={routeTimetable}
          routeTimetableLoading={routeTimetableLoading}
          vehicles={vehicles}
          showStopTimeline={showStopTimeline}
          getOffSoonMode={getOffSoonMode}
        />
      )}

      {/* MAP / LIVE TRACKING */}
      {tab === "map" && (
        <LiveMapScreen
          city={city}
          cities={cities}
          setCity={setCity}
          stops={stops}
          routes={routesSorted}
          vehicles={vehicles}
          filteredVehicles={filteredVehicles}
          routeFilter={routeFilter}
          setRouteFilter={setRouteFilter}
          routeChipList={routeChipList}
          defaultLiveRouteLabels={defaultLiveRouteLabels}
          defaultCenter={defaultCenter}
          selectedMapStop={selectedMapStop}
          selectedMapStopDepartures={selectedMapStopDepartures}
          selectedMapStopLoading={selectedMapStopLoading}
          selectedMapStopError={selectedMapStopError}
          setSelectedMapStop={setSelectedMapStop}
          selectedStopMarkerRef={selectedStopMarkerRef}
          selectedVehicleId={selectedVehicleId}
          setSelectedVehicleId={setSelectedVehicleId}
          vehiclesLoading={vehiclesLoading}
          vehiclesError={vehiclesError}
          vehiclesUpdatedAt={vehiclesUpdatedAt}
          vehiclesRefreshing={vehiclesRefreshing}
          onRefreshVehicles={loadVehicles}
          onLockRoute={(route) => lockRoute(route)}
          onSelectRoute={(value) => chooseRouteFilter(value)}
        />
      )}

      {selectedStop ? (
        <StopDetailSheet
          stop={selectedStop}
          departures={stopDetailDepartures}
          loading={stopDetailLoading}
          error={stopDetailError}
          onClose={closeStopDetail}
          onOpenRoute={openRouteFromDeparture}
          onViewMap={openMapAtStop}
          onBoardHere={(stop) => { setBoardingStop({ ...stop, departures: stopDetailDepartures }); closeStopDetail(); }}
        />
      ) : null}

      {boardingStop ? (
        <BoardingModeScreen
          stop={boardingStop}
          departures={boardingStop?.departures || stopDetailDepartures}
          allStops={allStops}
          userLocation={userLocation}
          setUserLocation={setUserLocation}
          onClose={() => setBoardingStop(null)}
          onOpenLive={(stop) => { setBoardingStop(null); openMapAtStop(stop); }}
          onPanic={() => { setBoardingStop(null); requestNearby(); setTab("panic"); }}
        />
      ) : null}

      {/* PANIC MODE */}
      {tab === "panic" && (
        <PanicScreen
          plan={plan}
          nearestBoard={nearestBoard}
          walkingSpeedMpm={walkingSpeedMpm}
          userLocation={userLocation}
          requestNearby={requestNearby}
          onBack={() => setTab("home")}
          onOpenLive={(stop) => { if (stop) openMapAtStop(stop); else setTab("map"); }}
        />
      )}

      {/* JOURNEY COMPANION */}
      {tab === "journey" && (
        <JourneyCompanionScreen
          plan={activeJourneyPlan || plan}
          vehicles={vehicles}
          walkingSpeedMpm={walkingSpeedMpm}
          nearestBoard={nearestBoard}
          onBack={() => setTab("home")}
          onOpenMap={() => setTab("map")}
          onPanic={() => { requestNearby(); setTab("panic"); }}
          onShareFollow={shareFollow}
        />
      )}

      {/* REPORT / SUPPORT */}
      {tab === "report" && (
        <ReportSupportScreen
          city={city}
          cities={cities}
          setCity={setCity}
          routes={routesSorted}
          stops={stops}
          vehicles={vehicles}
          reports={reports}
          setReports={setReports}
          onBack={() => setTab("settings")}
          onOpenLive={() => setTab("map")}
          onBrowseRoutes={() => setTab("routes")}
        />
      )}

      {/* FAVORITES */}
      {tab === "favorites" && (
        <FavoritesScreen
          favorites={favorites}
          cities={cities}
          onRemove={(f) => setFavorites((prev) => prev.filter((x) => !(x.city === f.city && x.route_id === f.route_id)))}
          onRename={renameFavorite}
          onOpenRouteFromFav={openRouteFromFavorite}
          onShowLiveFromFav={showLiveFromFavorite}
          onBrowseRoutes={() => setTab("routes")}
          routeColors={routeColors}
          vehicles={vehicles}
        />
      )}

      {/* INTERESTS */}
      {tab === "interests" && (
        <InterestsScreen city={city} cities={cities} setCity={setCity} />
      )}

      {/* ALARM */}
      {tab === "alarm" && (
        <BusAlarmScreen
          favorites={favorites}
          nearestBoard={nearestBoard}
          walkingSpeedMpm={walkingSpeedMpm}
          setWalkingSpeedMpm={setWalkingSpeedMpm}
          onBack={() => setTab("settings")}
        />
      )}

      {/* SETTINGS */}
      {tab === "settings" && (
        <SettingsScreen
          feedStatus={feedStatus}
          darkMode={darkMode}
          setDarkMode={setDarkMode}
          units={units}
          setUnits={setUnits}
          reducedMotion={reducedMotion}
          setReducedMotion={setReducedMotion}
          journeyPreference={journeyPreference}
          setJourneyPreference={setJourneyPreference}
          walkingSpeedMpm={walkingSpeedMpm}
          setWalkingSpeedMpm={setWalkingSpeedMpm}
          openAlarm={() => setTab("alarm")}
          city={city}
          cities={cities}
          setCity={setCity}
          stops={stops}
          routes={routes}
          vehicles={vehicles}
          vehiclesUpdatedAt={vehiclesUpdatedAt}
          reports={reports}
          openSupport={() => setTab("report")}
          clearReports={clearReports}
          clearLastPlan={clearLastPlan}
          clearRecentStops={clearRecentStops}
          resetUiPreferences={resetUiPreferences}
          accessibilityMode={accessibilityMode}
          setAccessibilityMode={setAccessibilityMode}
          largeTouchTargets={largeTouchTargets}
          setLargeTouchTargets={setLargeTouchTargets}
          voiceHintMode={voiceHintMode}
          setVoiceHintMode={setVoiceHintMode}
          showStopTimeline={showStopTimeline}
          setShowStopTimeline={setShowStopTimeline}
          getOffSoonMode={getOffSoonMode}
          setGetOffSoonMode={setGetOffSoonMode}
          locationPermission={locationPermission}
          userLocation={userLocation}
          requestNearby={requestNearby}
        />
      )}

      <BottomNav tab={tab} setTab={setTab} />
    </div>
  );
}
