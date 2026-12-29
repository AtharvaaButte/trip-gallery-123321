import { useCallback, useEffect, useRef } from 'react';

export function useTapUnlock(onUnlock, { requiredTaps = 5, resetWindowMs = 1800 } = {}) {
  const countRef = useRef(0);
  const timerRef = useRef(null);

  const reset = useCallback(() => {
    countRef.current = 0;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => reset, [reset]);

  const registerTap = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    countRef.current += 1;

    if (countRef.current >= requiredTaps) {
      reset();
      onUnlock?.();
      return;
    }

    timerRef.current = setTimeout(() => {
      countRef.current = 0;
      timerRef.current = null;
    }, resetWindowMs);
  }, [onUnlock, requiredTaps, reset, resetWindowMs]);

  return { registerTap, reset };
}
