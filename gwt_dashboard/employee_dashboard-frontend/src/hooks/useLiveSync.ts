import { useEffect, useRef } from 'react';

/**
 * Subscribe a dashboard view to live cross-device updates via:
 * - WebSocket / internal `gw:hrms-sync` events
 * - Optional extra custom window events (e.g. `gw:notifications-updated`)
 * - Window focus & tab visibility return (throttled safely)
 * - Periodic background polling from the MySQL API
 */
export const useLiveSync = (
  onSync: () => void | Promise<void>,
  options: { intervalMs?: number; extraEvents?: string[]; runOnMount?: boolean } = {}
): void => {
  const { intervalMs = 15000, extraEvents = [], runOnMount = true } = options;
  const onSyncRef = useRef(onSync);
  onSyncRef.current = onSync;
  const lastRunRef = useRef<number>(0);

  useEffect(() => {
    const runImmediate = () => {
      lastRunRef.current = Date.now();
      void onSyncRef.current();
    };

    const runThrottled = () => {
      if (Date.now() - lastRunRef.current < 1500) return;
      runImmediate();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        runThrottled();
      }
    };

    if (runOnMount) runImmediate();
    window.addEventListener('gw:hrms-sync', runImmediate);
    window.addEventListener('focus', runThrottled);
    document.addEventListener('visibilitychange', handleVisibility);
    extraEvents.forEach((evt) => window.addEventListener(evt, runImmediate));

    const timer = intervalMs > 0 ? window.setInterval(runImmediate, intervalMs) : null;

    return () => {
      window.removeEventListener('gw:hrms-sync', runImmediate);
      window.removeEventListener('focus', runThrottled);
      document.removeEventListener('visibilitychange', handleVisibility);
      extraEvents.forEach((evt) => window.removeEventListener(evt, runImmediate));
      if (timer !== null) window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalMs, extraEvents.join('|'), runOnMount]);
};

export default useLiveSync;
