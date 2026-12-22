import { useSyncExternalStore } from 'react';
import { isManager } from './surface';

const mq = matchMedia('(min-width: 820px)');
const subscribe = (cb: () => void) => { mq.addEventListener('change', cb); return () => mq.removeEventListener('change', cb); };

/** List and detail side by side: the full tab, unless its window is very narrow. */
export const useWide = () => useSyncExternalStore(subscribe, () => isManager && mq.matches);
