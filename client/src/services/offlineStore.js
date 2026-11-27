// IndexedDB storage for the offline report queue and the last viewed workspace.
const DB_NAME = 'cityfix-offline';
const QUEUE = 'queue';
const SNAPSHOTS = 'snapshots';
export const QUEUE_EVENT = 'cityfix:queue-changed';
const LEGACY_KEY = 'cityfix_offline_complaint_queue_v1';

let dbPromise;
const open = () => {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(QUEUE, { keyPath: 'id' });
        req.result.createObjectStore(SNAPSHOTS);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch((err) => {
      dbPromise = undefined;
      throw err;
    });
  }
  return dbPromise;
};

const run = async (store, mode, action) => {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
};

const changed = () => window.dispatchEvent(new Event(QUEUE_EVENT));

export const newId = () =>
  globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

export const listQueue = async (userId) => {
  const all = (await run(QUEUE, 'readonly', (s) => s.getAll())) || [];
  return all.filter((item) => item.userId === userId).sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
};

export const putQueued = async (item) => {
  await run(QUEUE, 'readwrite', (s) => s.put(item));
  changed();
};

export const removeQueued = async (id) => {
  await run(QUEUE, 'readwrite', (s) => s.delete(id));
  changed();
};

export const saveSnapshot = (userId, data) => run(SNAPSHOTS, 'readwrite', (s) => s.put(data, userId)).catch(() => {});
export const loadSnapshot = (userId) => run(SNAPSHOTS, 'readonly', (s) => s.get(userId)).catch(() => null);
export const clearSnapshot = (userId) => run(SNAPSHOTS, 'readwrite', (s) => s.delete(userId)).catch(() => {});

/** Move reports queued by the previous version (localStorage) to the signed-in user. */
export const migrateLegacyQueue = async (userId) => {
  let old;
  try {
    old = JSON.parse(localStorage.getItem(LEGACY_KEY) || '[]');
  } catch {
    old = [];
  }
  for (const item of old) {
    const { photoDataUrl, photoName, id, queuedAt, ...fields } = item;
    const photos = [];
    if (photoDataUrl) {
      const blob = await (await fetch(photoDataUrl)).blob();
      photos.push({ blob, name: photoName || 'offline-evidence.jpg' });
    }
    await putQueued({ id: id || newId(), userId, queuedAt: queuedAt || new Date().toISOString(), fields, photos });
  }
  if (old.length) localStorage.removeItem(LEGACY_KEY);
};
