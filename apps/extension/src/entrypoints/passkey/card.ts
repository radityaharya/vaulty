import { useCallback, useEffect, useRef } from 'react';

/** This page is shown in two places: as a card in the web page that asked, and as a window of its own. */
export const inCard = window !== window.top;
if (inCard) document.documentElement.classList.add('card');

/**
 * In the card, a click only counts while Chrome itself reports the card as fully visible. Otherwise a page could
 * cover it with something else and have the user click through.
 */
export function useSeen() {
  const ref = useRef<HTMLElement>(null);
  const visible = useRef(!inCard);
  useEffect(() => {
    if (!inCard || !ref.current) return;
    const io = new IntersectionObserver((entries) => {
      visible.current = !!(entries.at(-1) as (IntersectionObserverEntry & { isVisible?: boolean }) | undefined)?.isVisible;
    }, { threshold: [0, 0.5, 1], trackVisibility: true, delay: 100 } as IntersectionObserverInit);
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  const seen = useCallback(async () => {
    for (let i = 0; i < 12 && !visible.current; i++) await new Promise((r) => setTimeout(r, 50));
    return visible.current;
  }, []);
  return { ref, seen };
}
