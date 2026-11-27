import { useState, useEffect, useCallback } from 'react';
import { syncOfflineQueue } from '../services/offlineQueue';
import { listQueue, removeQueued, putQueued, migrateLegacyQueue, QUEUE_EVENT } from '../services/offlineStore';

export const DATA_SYNCED_EVENT = 'cityfix:data-synced';

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

export const usePWA = (userId) => {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [queue, setQueue] = useState([]);
  const [syncMessage, setSyncMessage] = useState('');
  const [installed, setInstalled] = useState(isStandalone);

  const refresh = useCallback(async () => {
    try {
      setQueue(userId ? await listQueue(userId) : []);
    } catch {
      setQueue([]);
    }
  }, [userId]);

  const syncNow = useCallback(async () => {
    try {
      const { synced } = await syncOfflineQueue(userId);
      await refresh();
      if (synced > 0) {
        setSyncMessage(`Synced ${synced} offline complaint(s) to City Fix.`);
        window.dispatchEvent(new Event(DATA_SYNCED_EVENT));
        setTimeout(() => setSyncMessage(''), 5000);
      }
    } catch {
      // Storage or network unavailable; the next trigger retries.
    }
  }, [userId, refresh]);

  useEffect(() => {
    const online = () => {
      setIsOnline(true);
      syncNow();
    };
    const offline = () => setIsOnline(false);
    const beforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
    };
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    window.addEventListener('beforeinstallprompt', beforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    window.addEventListener(QUEUE_EVENT, refresh);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      window.removeEventListener('beforeinstallprompt', beforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener(QUEUE_EVENT, refresh);
    };
  }, [syncNow, refresh]);

  // Sync after sign-in / app start, and retry periodically while anything is waiting.
  useEffect(() => {
    (userId ? migrateLegacyQueue(userId) : Promise.resolve()).catch(() => {}).then(refresh).then(syncNow);
  }, [userId, refresh, syncNow]);

  const waiting = queue.filter((q) => !q.error).length;
  useEffect(() => {
    if (!waiting) return undefined;
    const id = setInterval(syncNow, 60000);
    return () => clearInterval(id);
  }, [waiting, syncNow]);

  // iOS has no install prompt; the user adds the app from the Share menu.
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);

  const installApp = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      return outcome === 'accepted';
    }
    if (isIos) window.alert('To install City Fix: tap the Share button, then "Add to Home Screen".');
    return false;
  };

  const retryQueued = async (item) => {
    const { error, ...rest } = item;
    await putQueued(rest);
    await syncNow();
  };

  return {
    isOnline,
    canInstall: !installed && Boolean(deferredPrompt || isIos),
    installApp,
    queue,
    syncMessage,
    retryQueued,
    discardQueued: (item) => removeQueued(item.id),
  };
};
