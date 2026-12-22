import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { RefreshCw } from 'lucide-react';
import { Button } from '@vaulty/ui/primitives/button';
import { Skeleton } from '@vaulty/ui/primitives/skeleton';
import { cn } from '@vaulty/ui/lib/utils';
import type { HealthItem } from '@/lib/messages';
import { healthQ, listQ } from '../lib/queries';
import { useSettings } from '../lib/use-settings';
import { healthIssues, healthScore, isExposed, isReused, isWeak, hasIssue } from '../lib/health';
import { ItemIcon } from '../components/ItemIcon';
import { PageHeader, Shell } from '../components/Shell';

const LIMIT = 30;

function why(i: HealthItem) {
  if (isExposed(i)) return `Found ${i.exposed!.toLocaleString()} times in known breaches`;
  if (isWeak(i)) return 'Weak: easy to guess';
  return i.reusedWith ? `Same password as ${i.reusedWith}` : 'Reused password';
}

function Score({ score, issues, checked }: { score: number; issues: number; checked: boolean }) {
  const r = 34, c = 2 * Math.PI * r;
  return (
    <section className="flex items-center gap-4 rounded-2xl bg-brand p-4 text-brand-foreground">
      <span className="relative grid size-20 shrink-0 place-items-center">
        <svg viewBox="0 0 80 80" className="absolute inset-0" aria-hidden>
          <circle cx="40" cy="40" r={r} fill="none" stroke="#16140F" strokeOpacity={0.14} strokeWidth="8" />
          <circle cx="40" cy="40" r={r} fill="none" stroke="#16140F" strokeWidth="8" strokeLinecap="round" transform="rotate(-90 40 40)" strokeDasharray={`${(score / 100) * c} ${c}`} />
        </svg>
        <span className="text-center leading-none">
          <b data-testid="health-score" className="font-display text-2xl">{score}</b>
          <span className="block text-[11px] font-semibold">/ 100</span>
        </span>
      </span>
      <div>
        <h2 className="font-display text-[17px] font-bold">{issues === 0 ? 'Looking good' : `${issues} to fix`}</h2>
        <p className="mt-1 text-xs text-[#2E3A10]">
          {issues === 0 ? 'No weak or reused passwords.' : 'Start with the ones at the top of the list.'}
          {checked ? '' : ' Breaches not checked.'}
        </p>
      </div>
    </section>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 px-1 text-[11.5px] font-semibold text-muted-foreground">{title}</h3>
      <div className="rounded-xl border border-border bg-card p-1">{children}</div>
    </section>
  );
}

function Row({ item, detail, bad, action, onClick }: { item: HealthItem; detail: string; bad?: boolean; action: string; onClick: () => void }) {
  return (
    <div data-testid="health-row" className="flex items-center gap-[11px] rounded-lg p-2">
      <ItemIcon type={1} name={item.name} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.5px] font-semibold">{item.name}</div>
        <div className={cn('truncate text-xs', bad ? 'text-destructive-text' : 'text-muted-foreground')}>{detail}</div>
      </div>
      <Button variant="outline" size="sm" aria-label={`${action} ${item.name}`} onClick={onClick}>{action}</Button>
    </div>
  );
}

export function Health() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [shown, setShown] = useState(LIMIT);
  const { settings, patch } = useSettings();
  const exposedOn = !!settings?.breachCheck;
  const q = useQuery({ ...healthQ(exposedOn), enabled: !!settings });
  const list = useQuery(listQ);
  const editable = new Set(list.data?.items.filter((i) => !i.deleted).map((i) => i.id));
  const items = (q.data?.items ?? []).filter((i) => editable.has(i.id));
  const rank = (i: HealthItem) => (isExposed(i) ? 0 : isWeak(i) ? 1 : 2);
  const fix = items.filter(hasIssue).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const noTotp = items.filter((i) => !i.hasTotp);
  const edit = (id: string) => void nav({ to: '/edit/$id', params: { id } });
  const stats: [string, number | string, string][] = [
    ['Weak', items.filter(isWeak).length, 'text-destructive-text'],
    ['Reused', items.filter(isReused).length, 'text-foreground'],
    ['Exposed', q.data?.checkedExposed ? items.filter(isExposed).length : 'Off', q.data?.checkedExposed ? 'text-destructive-text' : 'text-muted-foreground'],
  ];

  return (
    <Shell section="health">
      <PageHeader title="Health">
        {q.data && <span className="text-xs text-muted-foreground">Checked {new Date(q.data.checkedAt).toLocaleTimeString(undefined, { timeStyle: 'short' })}</span>}
        <Button variant="ghost" size="icon" aria-label="Check again" onClick={() => void qc.invalidateQueries({ queryKey: ['health'] })}>
          <RefreshCw className={cn(q.isFetching && 'animate-spin')} />
        </Button>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[480px] flex-col gap-3 px-4 pb-4">
          {q.isError && <p role="alert" className="text-destructive-text">{q.error.message}</p>}
          {!q.data && !q.isError && <><Skeleton className="h-28 rounded-2xl" /><Skeleton className="h-20 rounded-xl" /></>}
          {q.data && (
            <>
              <Score score={healthScore(items)} issues={healthIssues(items)} checked={q.data.checkedExposed} />
              <div className="grid grid-cols-3 gap-2">
                {stats.map(([label, n, color]) => (
                  <div key={label} data-testid={`health-${label.toLowerCase()}`} className="rounded-xl border border-border bg-card p-3">
                    <div className={cn('font-display text-xl font-bold', color)}>{n}</div>
                    <div className="text-xs font-semibold">{label}</div>
                  </div>
                ))}
              </div>
              {!exposedOn && (
                <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
                  <p className="flex-1 text-xs text-muted-foreground">Check Have I Been Pwned for breached passwords. Only a short hash prefix leaves your browser.</p>
                  <Button variant="outline" size="sm" onClick={() => void patch({ breachCheck: true })}>Turn on</Button>
                </div>
              )}
              {fix.length > 0 && (
                <Group title="Fix these first">
                  {fix.slice(0, shown).map((i) => <Row key={i.id} item={i} detail={why(i)} bad={isExposed(i) || isWeak(i)} action="Change" onClick={() => edit(i.id)} />)}
                  {fix.length > shown && <Button variant="ghost" size="sm" className="w-full" onClick={() => setShown(shown + LIMIT)}>Show {Math.min(LIMIT, fix.length - shown)} more of {fix.length - shown}</Button>}
                </Group>
              )}
              {noTotp.length > 0 && (
                <Group title={`No one-time code saved (${noTotp.length})`}>
                  {noTotp.slice(0, 5).map((i) => <Row key={i.id} item={i} detail={i.username || 'No username'} action="Add" onClick={() => edit(i.id)} />)}
                </Group>
              )}
            </>
          )}
        </div>
      </div>
    </Shell>
  );
}
