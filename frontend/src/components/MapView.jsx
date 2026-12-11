import React, { useMemo } from "react";
import { MapContainer, TileLayer, Marker, Polyline, useMapEvents } from "react-leaflet";
import L from "leaflet";

const defaultCenter = { lat: 34.7071, lon: 33.0226 };

function busLabelIcon(label) {
  const safe = (label || "").toString().slice(0, 6);
  return L.divIcon({
    className: "bus-marker",
    html: `<div style="background:#111;color:#fff;border-radius:18px;padding:6px 8px;font-weight:700">${safe}</div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

function ViewportEvents({ onBoundsChange }) {
  useMapEvents({
    moveend(e) {
      if (!onBoundsChange) return;
      const b = e.target.getBounds();
      onBoundsChange({
        min_lat: b.getSouth(),
        min_lon: b.getWest(),
        max_lat: b.getNorth(),
        max_lon: b.getEast(),
      });
    },
    zoomend(e) {
      if (!onBoundsChange) return;
      const b = e.target.getBounds();
      onBoundsChange({
        min_lat: b.getSouth(),
        min_lon: b.getWest(),
        max_lat: b.getNorth(),
        max_lon: b.getEast(),
      });
    },
  });
  return null;
}

export default function MapView({
  center,
  zoom = 13,
  buses = [],
  routeLine,
  onBoundsChange,
}) {
  const mapCenter = useMemo(() => {
    if (center) return { lat: center.lat, lng: center.lon };
    return { lat: defaultCenter.lat, lng: defaultCenter.lon };
  }, [center]);

  const line = useMemo(() => {
    if (!routeLine || !routeLine.length) return null;
    return routeLine.map(p => [p.lat, p.lon]);
  }, [routeLine]);

  return (
    <MapContainer
      center={mapCenter}
      zoom={zoom}
      style={{ height: "100%", width: "100%" }}
      zoomControl={false}
    >
      <TileLayer
        attribution="© OpenStreetMap"
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />

      <ViewportEvents onBoundsChange={onBoundsChange} />

      {line && <Polyline positions={line} />}

      {buses.map(b => (
        <Marker
          key={b.vehicle_id || b.id}
          position={[b.lat, b.lon]}
          icon={busLabelIcon(b.route_label || b.route_short_name || b.route_id)}
        />
      ))}
    </MapContainer>
  );
}
