import type { ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { send } from '@/lib/messages';
import { cachedHealthQ } from '../lib/queries';
import { useWide } from '../lib/use-wide';
import { healthIssues } from '../lib/health';
import { BottomNav, Rail, type Section } from './vaulty/layout';

const PATH = { vault: '/', generate: '/generate', health: '/health', settings: '/settings' } as const;

/** Rail on the left when wide, bottom navigation when narrow. */
export function Shell({ section, hideNav, children }: { section: Section; hideNav?: boolean; children: ReactNode }) {
  const wide = useWide();
  const nav = useNavigate();
  const health = useQuery(cachedHealthQ);
  const issues = healthIssues(health.data?.items ?? []);
  const go = (s: Section) => void nav({ to: PATH[s] });
  return (
    <div className={wide ? 'flex h-full' : 'flex h-full flex-col'}>
      {wide && <Rail active={section} healthIssues={issues} onNavigate={go} onLock={() => void send({ t: 'lock' })} />}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
      {!wide && !hideNav && <BottomNav active={section} healthIssues={issues} onNavigate={go} />}
    </div>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex shrink-0 items-center gap-2 px-4 pb-2.5 pt-3.5">
      <h1 className="font-display text-xl font-bold">{title}</h1>
      <span className="flex-1" />
      {children}
    </header>
  );
}
