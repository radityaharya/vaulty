import { useEffect, useState } from 'react';

let push: ((m: string) => void) | null = null;
export const toast = (m: string) => push?.(m);

export function Toaster() {
  const [msg, setMsg] = useState<{ m: string; k: number } | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    push = (m) => {
      clearTimeout(t);
      setMsg({ m, k: Date.now() });
      t = setTimeout(() => setMsg(null), 1600);
    };
    return () => { push = null; clearTimeout(t); };
  }, []);
  if (!msg) return null;
  return (
    <div key={msg.k} role="status" aria-live="polite"
      className="animate-in-fast pointer-events-none fixed inset-x-0 bottom-3 z-50 flex justify-center">
      <div className="rounded-full bg-foreground px-3 py-1.5 text-xs font-medium text-background shadow-lg">{msg.m}</div>
    </div>
  );
}
