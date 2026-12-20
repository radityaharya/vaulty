import { useSyncExternalStore } from 'react';

const mq = matchMedia('(min-width: 640px)');
const subscribe = (cb: () => void) => { mq.addEventListener('change', cb); return () => mq.removeEventListener('change', cb); };

/** Two panes: the popup in its 760px layout, or a side panel dragged wide. */
export const useWide = () => useSyncExternalStore(subscribe, () => mq.matches);
