import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/** Authority boundary editor: tap the map to add points around the service area. */
export default function ServiceAreaMap({ initial = [], onSave, busy }) {
  const holder = useRef(null);
  const layer = useRef(null);
  const [points, setPoints] = useState(initial);

  useEffect(() => {
    const start = initial[0] || { lat: 28.6445, lng: 77.19 };
    const map = L.map(holder.current).setView([start.lat, start.lng], initial.length ? 13 : 11);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    layer.current = L.layerGroup().addTo(map);
    map.on('click', (e) =>
      setPoints((prev) =>
        prev.length >= 50 ? prev : [...prev, { lat: Number(e.latlng.lat.toFixed(6)), lng: Number(e.latlng.lng.toFixed(6)) }]
      )
    );
    const timer = setTimeout(() => map.invalidateSize(), 150);
    return () => {
      clearTimeout(timer);
      map.remove();
    };
  }, []);

  useEffect(() => {
    const group = layer.current;
    if (!group) return;
    group.clearLayers();
    points.forEach((p) => L.circleMarker([p.lat, p.lng], { radius: 5, color: '#C4622D' }).addTo(group));
    if (points.length > 1) {
      L.polygon(points.map((p) => [p.lat, p.lng]), { color: '#123129', weight: 2, fillOpacity: 0.12 }).addTo(group);
    }
  }, [points]);

  return (
    <div style={{ display: 'grid', gap: '10px' }}>
      <div ref={holder} style={{ height: '300px', borderRadius: '14px', border: '1px solid var(--line)', zIndex: 1 }} />
      <span className="hint">
        {points.length} boundary point(s). Tap the map to add points; at least 3 are needed.
      </span>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <button type="button" className="btn small" disabled={!points.length} onClick={() => setPoints(points.slice(0, -1))}>
          Undo last point
        </button>
        <button type="button" className="btn small" disabled={!points.length} onClick={() => setPoints([])}>
          Clear boundary
        </button>
        <button
          type="button"
          className="btn small primary"
          disabled={busy || (points.length > 0 && points.length < 3)}
          onClick={() => onSave(points)}
        >
          Set demarcated area
        </button>
      </div>
    </div>
  );
}
