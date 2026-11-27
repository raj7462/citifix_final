import React from 'react';

export default function PWAStatusBanner({ isOnline, queue, syncMessage, onRetry, onDiscard }) {
  const failed = queue.filter((q) => q.error);
  const waiting = queue.length - failed.length;
  if (isOnline && queue.length === 0 && !syncMessage) return null;

  return (
    <div className={`pwa-banner ${!isOnline ? 'offline' : ''}`} role="status" aria-live="polite">
      {!isOnline && (
        <span>
          <strong>Offline Mode:</strong> Showing your last saved data. New reports are queued on this device and sync when online.
        </span>
      )}
      {waiting > 0 && (
        <span>
          <strong>{waiting}</strong> offline complaint(s) queued for automatic sync.
        </span>
      )}
      {failed.map((item) => (
        <span key={item.id} className="pwa-failed">
          Could not send “{item.fields.title}”: {item.error}
          <button type="button" onClick={() => onRetry(item)}>Retry</button>
          <button
            type="button"
            onClick={() => window.confirm('Discard this unsent report?') && onDiscard(item)}
          >
            Discard
          </button>
        </span>
      ))}
      {syncMessage && <span>{syncMessage}</span>}
    </div>
  );
}
