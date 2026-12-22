import { useEffect, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { ChevronLeft } from 'lucide-react';
import { Button } from '@vaulty/ui/primitives/button';
import { overlayOpen } from '../lib/overlay';
import { isManager } from '../lib/surface';
import { Sidebar } from './Sidebar';

/** Navigation on the left in the full tab. The popup and side panel show one screen at a time with a way back. */
export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full">
      {isManager && <Sidebar />}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  const nav = useNavigate();
  useEffect(() => {
    if (isManager) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !overlayOpen()) { e.preventDefault(); void nav({ to: '/' }); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nav]);
  return (
    <header className={isManager ? 'mx-auto flex h-20 w-full max-w-[680px] shrink-0 items-center gap-1.5 px-4' : 'flex h-14 shrink-0 items-center gap-1.5 px-3'}>
      {!isManager && <Button variant="ghost" size="icon" aria-label="Back" onClick={() => void nav({ to: '/' })}><ChevronLeft /></Button>}
      <h1 className={isManager ? 'font-display text-2xl font-bold' : 'px-1 font-display text-xl font-bold'}>{title}</h1>
      <span className="flex-1" />
      {children}
    </header>
  );
}
