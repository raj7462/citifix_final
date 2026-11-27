import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

const DEFAULT_CENTER = { lat: 28.6445, lng: 77.3330 };

export async function reverseGeocodeCoords(lat, lng) {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`;
  const res = await fetch(url, {
    headers: { 'Accept-Language': 'en' },
  });
  if (!res.ok) throw new Error('Reverse geocoding failed');
  const data = await res.json();
  const addr = data.address || {};
  const street = [addr.house_number, addr.road, addr.neighbourhood || addr.suburb]
    .filter(Boolean)
    .join(', ');
  const locality =
    addr.suburb || addr.neighbourhood || addr.city_district || addr.town || addr.city || '';
  return {
    lat: Number(Number(lat).toFixed(6)),
    lng: Number(Number(lng).toFixed(6)),
    street: street || data.display_name || '',
    locality,
    fullAddress: data.display_name || '',
  };
}

export default function LocationPickerMap({
  lat,
  lng,
  readOnly = false,
  height = '230px',
  onLocationResolved,
}) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markerRef = useRef(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const hasCoords =
    lat !== null &&
    lat !== undefined &&
    lat !== '' &&
    lng !== null &&
    lng !== undefined &&
    lng !== '' &&
    Number.isFinite(Number(lat)) &&
    Number.isFinite(Number(lng));

  const activeLat = hasCoords ? Number(lat) : DEFAULT_CENTER.lat;
  const activeLng = hasCoords ? Number(lng) : DEFAULT_CENTER.lng;

  const handlePinChange = async (nextLat, nextLng) => {
    if (!onLocationResolved) return;
    setBusy(true);
    setStatusMsg('Tracing exact street address...');
    try {
      const resolved = await reverseGeocodeCoords(nextLat, nextLng);
      setStatusMsg(resolved.fullAddress || `Pinned at ${resolved.lat}, ${resolved.lng}`);
      onLocationResolved(resolved);
    } catch {
      const cleanLat = Number(Number(nextLat).toFixed(6));
      const cleanLng = Number(Number(nextLng).toFixed(6));
      setStatusMsg(`Pinned at ${cleanLat}, ${cleanLng}`);
      onLocationResolved({
        lat: cleanLat,
        lng: cleanLng,
        street: '',
        locality: '',
        fullAddress: '',
      });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current).setView([activeLat, activeLng], hasCoords ? 17 : 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    const marker = L.marker([activeLat, activeLng], { draggable: !readOnly }).addTo(map);

    if (!readOnly) {
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        handlePinChange(pos.lat, pos.lng);
      });

      map.on('click', (e) => {
        marker.setLatLng(e.latlng);
        handlePinChange(e.latlng.lat, e.latlng.lng);
      });
    }

    mapInstanceRef.current = map;
    markerRef.current = marker;

    // Ensure proper tile sizing inside animated modals
    const resizeTimer = setTimeout(() => {
      if (mapInstanceRef.current) mapInstanceRef.current.invalidateSize();
    }, 120);

    return () => {
      clearTimeout(resizeTimer);
      map.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
    };
  }, [readOnly]);

  useEffect(() => {
    if (!mapInstanceRef.current || !markerRef.current || !hasCoords) return;
    const target = [Number(lat), Number(lng)];
    markerRef.current.setLatLng(target);
    mapInstanceRef.current.setView(target, 17);
  }, [lat, lng, hasCoords]);

  const handleStreetSearch = async () => {
    if (!searchQuery.trim()) return;
    setBusy(true);
    setStatusMsg('Searching street map...');
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
        searchQuery.trim()
      )}&limit=1&addressdetails=1`;
      const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
      const results = await res.json();
      if (!results.length) {
        setStatusMsg('Location not found. Try a nearby landmark or click directly on the map.');
        return;
      }
      const hit = results[0];
      const nextLat = Number(hit.lat);
      const nextLng = Number(hit.lon);
      if (mapInstanceRef.current && markerRef.current) {
        markerRef.current.setLatLng([nextLat, nextLng]);
        mapInstanceRef.current.setView([nextLat, nextLng], 17);
      }
      await handlePinChange(nextLat, nextLng);
    } catch {
      setStatusMsg('Street search unavailable right now. Click on the map to place the pin.');
    } finally {
      setBusy(false);
    }
  };

  const googleMapsPinUrl = `https://www.google.com/maps?q=${activeLat},${activeLng}`;
  const googleMapsDirUrl = `https://www.google.com/maps/dir/?api=1&destination=${activeLat},${activeLng}`;

  return (
    <div style={{ display: 'grid', gap: '8px' }}>
      {!readOnly && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleStreetSearch();
              }
            }}
            placeholder="Search street, sector, road, or landmark on map..."
            style={{
              flex: 1,
              minWidth: '180px',
              padding: '8px 12px',
              borderRadius: '10px',
              border: '1px solid var(--line)',
            }}
          />
          <button type="button" className="btn ghost sm" disabled={busy} onClick={handleStreetSearch}>
            Find on Map
          </button>
        </div>
      )}

      <div
        ref={mapContainerRef}
        style={{
          width: '100%',
          height,
          borderRadius: '14px',
          border: '1px solid var(--line)',
          overflow: 'hidden',
          zIndex: 1,
        }}
      />

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px',
          fontSize: '12.5px',
          color: 'var(--muted)',
        }}
      >
        <span style={{ flex: '1 1 220px' }}>
          {statusMsg ||
            (hasCoords
              ? `Exact coordinates: ${activeLat.toFixed(5)}, ${activeLng.toFixed(5)}`
              : 'Click anywhere on the street map or drag the marker to pin the exact issue spot.')}
        </span>
        {hasCoords && (
          <span style={{ display: 'inline-flex', gap: '12px', flexWrap: 'wrap' }}>
            <a
              href={googleMapsPinUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{ fontWeight: 700, color: 'var(--orange-deep, #A24E1F)' }}
            >
              Google Maps ↗
            </a>
            {readOnly && (
              <a
                href={googleMapsDirUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ fontWeight: 700, color: 'var(--green, #123129)' }}
              >
                Directions ↗
              </a>
            )}
          </span>
        )}
      </div>
    </div>
  );
}
