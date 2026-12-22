import { useEffect } from 'react';
import type { Settings } from '@/lib/storage';

// The setting lives in the background and arrives a moment late. The last value is applied right away so dark mode does not flash.
const KEY = 'vaulty-theme';
const last = localStorage.getItem(KEY);
document.documentElement.classList.toggle('dark', last === 'dark' || (last !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches));

/** Applies `.dark` from the manual override, falling back to prefers-color-scheme. */
export function useTheme(theme: Settings['theme'] | undefined) {
  useEffect(() => {
    if (!theme) return;
    localStorage.setItem(KEY, theme);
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
