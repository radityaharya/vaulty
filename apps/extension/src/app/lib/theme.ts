import { useEffect } from 'react';
import type { Settings } from '@/lib/storage';

/** Applies `.dark` from the manual override, falling back to prefers-color-scheme. */
export function useTheme(theme: Settings['theme']) {
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}
