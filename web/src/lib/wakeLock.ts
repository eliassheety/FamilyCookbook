// Screen Wake Lock hook for hands-free cooking mode (Android Chrome, Edge, iOS Safari 16.4+).
import { useCallback, useEffect, useRef, useState } from 'react';

export function useWakeLock() {
  const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator && !!navigator.wakeLock;
  const [active, setActive] = useState(false);
  const wantedRef = useRef(false);
  const sentinelRef = useRef<WakeLockSentinel | null>(null);

  const acquire = useCallback(async () => {
    const wl = navigator.wakeLock;
    if (!wl) return false;
    try {
      if (sentinelRef.current && !sentinelRef.current.released) return true;
      const sentinel = await wl.request('screen');
      sentinelRef.current = sentinel;
      setActive(true);
      sentinel.addEventListener?.('release', () => {
        if (sentinelRef.current === sentinel) sentinelRef.current = null;
        if (!wantedRef.current || document.visibilityState !== 'visible') setActive(false);
      });
      return true;
    } catch {
      setActive(false);
      return false;
    }
  }, []);

  const release = useCallback(async () => {
    wantedRef.current = false;
    setActive(false);
    const s = sentinelRef.current;
    sentinelRef.current = null;
    if (s && !s.released) await s.release().catch(() => undefined);
  }, []);

  const toggle = useCallback(async () => {
    if (wantedRef.current) {
      await release();
    } else {
      wantedRef.current = true;
      const ok = await acquire();
      if (!ok) wantedRef.current = false;
    }
  }, [acquire, release]);

  const setEnabled = useCallback(
    async (on: boolean) => {
      if (on) {
        wantedRef.current = true;
        const ok = await acquire();
        if (!ok) wantedRef.current = false;
      } else {
        await release();
      }
    },
    [acquire, release],
  );

  // Browsers automatically release wake locks when backgrounded; re-acquire on return if user kept it on.
  useEffect(() => {
    if (!supported) return;
    const onVis = () => {
      if (document.visibilityState === 'visible' && wantedRef.current) void acquire();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      void release();
    };
  }, [supported, acquire, release]);

  return { supported, active, toggle, setEnabled };
}
