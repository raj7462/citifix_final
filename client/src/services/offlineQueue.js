import api from './api';
import { listQueue, putQueued, removeQueued, migrateLegacyQueue } from './offlineStore';

export const complaintForm = ({ id, queuedAt, fields, photos = [] }) => {
  const fd = new FormData();
  Object.entries(fields).forEach(([key, value]) => {
    if (value !== '' && value !== null && value !== undefined) fd.append(key, value);
  });
  fd.append('capturedAt', queuedAt);
  fd.append('clientRequestId', id);
  photos.forEach((p) => fd.append('photos', p.blob, p.name));
  return fd;
};

let running = null;

const sync = async (userId) => {
  await migrateLegacyQueue(userId);
  let synced = 0;
  for (const item of await listQueue(userId)) {
    if (item.error) continue; // rejected by the server; waits for the user to retry or discard
    try {
      await api.post('/complaints', complaintForm(item));
      await removeQueued(item.id);
      synced += 1;
    } catch (err) {
      const status = err.response?.status;
      if (status === 400 || status === 403) {
        await putQueued({ ...item, error: err.response.data?.message || 'The server rejected this report.' });
      } else {
        break; // offline, signed out or server busy: try again later
      }
    }
  }
  return { synced };
};

/** Upload queued reports. Concurrent calls (including other tabs) share one run. */
export const syncOfflineQueue = (userId) => {
  if (!userId || !navigator.onLine) return Promise.resolve({ synced: 0 });
  if (!running) {
    const job = () => sync(userId);
    running = (navigator.locks ? navigator.locks.request('cityfix-sync', job) : job()).finally(() => {
      running = null;
    });
  }
  return running;
};
