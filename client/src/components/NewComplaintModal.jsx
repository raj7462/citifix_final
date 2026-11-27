import React, { useState, useEffect, useRef } from 'react';
import api, { errorText } from '../services/api';
import { CATEGORIES, LOCALITIES, DEPARTMENT_BY_CATEGORY } from '../constants/civicData';
import { complaintForm } from '../services/offlineQueue';
import { putQueued, newId } from '../services/offlineStore';
import { compressImage } from '../services/images';
import { useAuth } from '../context/AuthContext';
import LocationPickerMap, { reverseGeocodeCoords } from './dashboard/LocationPickerMap';

export default function NewComplaintModal({ open, onClose, defaultLocality, onCreated, onJoinSimilar, onQueued }) {
  const { user } = useAuth();
  const requestId = useRef(newId());
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [locality, setLocality] = useState(defaultLocality || 'Rohini');
  const [landmark, setLandmark] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [coords, setCoords] = useState({ lat: '', lng: '' });
  const [gpsStatus, setGpsStatus] = useState('');
  const [photos, setPhotos] = useState([]); // [{ blob, name, url }]
  const [similarList, setSimilarList] = useState([]);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (defaultLocality) setLocality(defaultLocality);
  }, [defaultLocality]);

  const resetForm = () => {
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setTitle('');
    setCategory(CATEGORIES[0]);
    setLocality(defaultLocality || 'Rohini');
    setLandmark('');
    setDescription('');
    setTags('');
    setCoords({ lat: '', lng: '' });
    setGpsStatus('');
    setPhotos([]);
    setSimilarList([]);
    setError('');
    requestId.current = newId();
  };

  // Live duplicate check while citizen types
  useEffect(() => {
    if (!open || !navigator.onLine) return;
    const timer = setTimeout(() => {
      api
        .get('/complaints/similar', {
          params: { locality, category, q: title },
        })
        .then((res) => setSimilarList(res.data.similar || []))
        .catch(() => setSimilarList([]));
    }, 350);
    return () => clearTimeout(timer);
  }, [open, locality, category, title]);

  if (!open) return null;

  const matchKnownLocality = (detected) => {
    if (!detected) return '';
    const match = LOCALITIES.find(
      (l) => l.toLowerCase() === detected.toLowerCase() || detected.toLowerCase().includes(l.toLowerCase())
    );
    return match || detected;
  };

  const detectLocation = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation unavailable in this browser.');
      return;
    }
    setGpsStatus('Acquiring high-accuracy GPS coordinates...');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        setCoords({ lat, lng });
        setGpsStatus(`GPS locked: ${lat}, ${lng} (±${Math.round(pos.coords.accuracy)} m)`);
        try {
          const resolved = await reverseGeocodeCoords(lat, lng);
          if (resolved.locality) setLocality(matchKnownLocality(resolved.locality));
          if (resolved.street) setLandmark(resolved.street);
          if (resolved.fullAddress) {
            setGpsStatus(`GPS verified: ${resolved.fullAddress}`);
          }
        } catch {
          // keep GPS coordinates even if offline
        }
      },
      () => setGpsStatus('Location access denied. You can click directly on the street map below to pin the spot.'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const addPhotos = async (e) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    const room = 4 - photos.length;
    if (picked.length > room) setError('You can attach up to 4 photos.');
    const ready = await Promise.all(picked.slice(0, room).map(compressImage));
    setPhotos((prev) => [...prev, ...ready.map((p) => ({ ...p, url: URL.createObjectURL(p.blob) }))].slice(0, 4));
  };

  const removePhoto = (index) => {
    URL.revokeObjectURL(photos[index].url);
    setPhotos(photos.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !description.trim() || !locality.trim()) {
      setError('Please enter a title, locality, and description.');
      return;
    }

    setError('');
    setSubmitting(true);

    const report = {
      id: requestId.current,
      userId: user.id,
      queuedAt: new Date().toISOString(),
      fields: {
        title: title.trim(),
        description: description.trim(),
        category,
        locality: locality.trim(),
        landmark: landmark.trim(),
        tags,
        lat: coords.lat,
        lng: coords.lng,
      },
      photos: photos.map(({ blob, name }) => ({ blob, name })),
    };

    const queueIt = async () => {
      try {
        await putQueued(report);
        resetForm();
        onClose();
        onQueued();
      } catch {
        setError('This device could not save the report offline. Keep this form open and retry when connected.');
      }
    };

    try {
      if (!navigator.onLine) {
        await queueIt();
        return;
      }
      const res = await api.post('/complaints', complaintForm(report));
      resetForm();
      onCreated(res.data.complaint);
      onClose();
    } catch (err) {
      // A lost connection is queued; the request id prevents a duplicate if it did arrive.
      if (!err.response) await queueIt();
      else setError(errorText(err, 'Failed to file complaint.'));
    } finally {
      setSubmitting(false);
    }
  };

  const routedDept = DEPARTMENT_BY_CATEGORY[category] || 'Municipal Corporation of Delhi (MCD)';

  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card" style={{ maxWidth: '680px' }} role="dialog" aria-modal="true" aria-labelledby="newCompTitle">
        <div className="modal-head">
          <h2 id="newCompTitle" style={{ fontSize: '23px' }}>
            Report a Civic Problem
          </h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="Close">
            &times;
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="err">{error}</div>}

          <div className="ok-box" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <span>
              Auto-routed to: <strong>{routedDept}</strong>
            </span>
            <span className="tag o">Timestamped · {new Date().toLocaleDateString()}</span>
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '14px' }}>
            <div className="field">
              <label htmlFor="c-photo">1. Click or upload evidence photos (up to 4)</label>
              <div className="photo-picks">
                <label className="btn ghost sm">
                  Take photo
                  <input type="file" accept="image/*" capture="environment" onChange={addPhotos} hidden />
                </label>
                <label className="btn ghost sm">
                  From gallery
                  <input id="c-photo" type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple onChange={addPhotos} hidden />
                </label>
              </div>
              {photos.length > 0 && (
                <div className="photo-previews">
                  {photos.map((p, i) => (
                    <figure key={p.url}>
                      <img src={p.url} alt={`Selected evidence ${i + 1}`} />
                      <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => removePhoto(i)}>×</button>
                    </figure>
                  ))}
                </div>
              )}
            </div>

            <div className="field">
              <label htmlFor="c-category">2. Problem category</label>
              <select id="c-category" value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="c-locality">3. Pin exact location on Street Map or GPS</label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  id="c-locality"
                  type="text"
                  list="comp-localities"
                  value={locality}
                  onChange={(e) => setLocality(e.target.value)}
                  placeholder="Enter locality"
                />
                <button type="button" className="btn ghost sm" onClick={detectLocation}>
                  Use Live GPS
                </button>
              </div>
              <datalist id="comp-localities">
                {LOCALITIES.map((l) => (
                  <option key={l} value={l} />
                ))}
              </datalist>
              {gpsStatus && <small style={{ color: 'var(--green)' }}>{gpsStatus}</small>}

              <LocationPickerMap
                lat={coords.lat}
                lng={coords.lng}
                height="220px"
                onLocationResolved={({ lat: newLat, lng: newLng, street, locality: detectedLoc }) => {
                  setCoords({ lat: String(newLat), lng: String(newLng) });
                  if (detectedLoc) setLocality(matchKnownLocality(detectedLoc));
                  if (street) setLandmark(street);
                  setGpsStatus(`Exact spot pinned: ${newLat}, ${newLng}`);
                }}
              />
            </div>

            <div className="field">
              <label htmlFor="c-title">4. Short summary title</label>
              <input
                id="c-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Deep pothole on the main road"
              />
            </div>

            {/* Live Duplicate Check Panel */}
            {similarList.length > 0 && (
              <div
                style={{
                  background: 'var(--orange-soft)',
                  border: '1px solid rgba(196,98,45,0.4)',
                  borderRadius: '14px',
                  padding: '12px',
                  display: 'grid',
                  gap: '8px',
                }}
              >
                <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--orange-deep)' }}>
                  Similar open complaints in {locality} — add to an existing thread instead of duplicating:
                </div>
                {similarList.map((sim) => (
                  <div
                    key={sim._id}
                    style={{
                      background: '#fff',
                      padding: '8px 10px',
                      borderRadius: '10px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      fontSize: '14px',
                    }}
                  >
                    <div>
                      <strong>{sim.title}</strong>
                      <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
                        {sim.supporterCount || 1} supporter(s) · Status: {sim.status}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn green sm"
                      onClick={() => {
                        onClose();
                        onJoinSimilar(sim._id);
                      }}
                    >
                      Add to thread
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="field">
              <label htmlFor="c-landmark">Exact street / nearest landmark (auto-filled from pin or edit)</label>
              <input
                id="c-landmark"
                type="text"
                value={landmark}
                onChange={(e) => setLandmark(e.target.value)}
                placeholder="e.g. Near Sector 7 metro gate"
              />
            </div>

            <div className="field">
              <label htmlFor="c-desc">Description</label>
              <textarea
                id="c-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe severity, safety hazards, and how long it has persisted."
              />
            </div>

            <div className="field">
              <label htmlFor="c-tags">Tags (comma-separated)</label>
              <input
                id="c-tags"
                type="text"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="e.g. Pothole, Traffic, School Zone"
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" className="btn ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn" disabled={submitting}>
                {submitting ? 'Submitting...' : !navigator.onLine ? 'Save to Offline Queue' : 'Submit Complaint'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
