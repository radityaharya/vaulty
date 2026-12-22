import { useCallback, useLayoutEffect, useRef } from 'react';

/** A callback that keeps its identity but always runs the latest version. */
export function useStable<A extends unknown[]>(fn: (...a: A) => void) {
  const ref = useRef(fn);
  useLayoutEffect(() => { ref.current = fn; });
  return useCallback((...a: A) => ref.current(...a), []);
}
