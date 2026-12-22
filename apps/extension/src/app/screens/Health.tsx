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
import { isExposed, isReused, isWeak, hasIssue } from '../lib/health';
import { ItemIcon } from '../components/ItemIcon';
import { PageHeader, Shell } from '../components/Shell';

const LIMIT = 30;

function why(i: HealthItem) {
  if (isExposed(i)) return `Found ${i.exposed!.toLocaleString()} times in known breaches`;
  if (isWeak(i)) return 'Weak: easy to guess';
  return i.reusedWith ? `Same password as ${i.reusedWith}` : 'Reused password';
}

type Filter = 'all' | 'exposed' | 'weak' | 'reused';
const TEST = { all: hasIssue, exposed: isExposed, weak: isWeak, reused: isReused };

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 px-1 text-xs font-semibold text-muted-foreground">{title}</h3>
      <div className="rounded-xl border border-border bg-card p-1">{children}</div>
    </section>
  );
}

function Row({ item, detail, bad, action, onClick }: { item: HealthItem; detail: string; bad?: boolean; action: string; onClick: () => void }) {
  return (
    <div data-testid="health-row" className="flex items-center gap-[11px] rounded-lg p-2">
      <ItemIcon type={1} name={item.name} hosts={item.hosts} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">{item.name}</div>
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
  const [filter, setFilter] = useState<Filter>('all');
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
  const listed = fix.filter(TEST[filter]);
  const stats: [Filter, string, number | string][] = [
    ['exposed', 'Exposed', q.data?.checkedExposed ? items.filter(isExposed).length : 'Off'],
    ['weak', 'Weak', items.filter(isWeak).length],
    ['reused', 'Reused', items.filter(isReused).length],
  ];

  return (
    <Shell>
      <PageHeader title="Health">
        {q.data && <span className="text-xs text-muted-foreground">Checked {new Date(q.data.checkedAt).toLocaleTimeString(undefined, { timeStyle: 'short' })}</span>}
        <Button variant="ghost" size="icon" aria-label="Check again" onClick={() => void qc.invalidateQueries({ queryKey: ['health'] })}>
          <RefreshCw className={cn(q.isFetching && 'animate-spin')} />
        </Button>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[680px] flex-col gap-3 px-4 pb-4">
          {q.isError && <p role="alert" className="text-destructive-text">{q.error.message}</p>}
          {!q.data && !q.isError && <><Skeleton className="h-28 rounded-2xl" /><Skeleton className="h-20 rounded-xl" /></>}
          {q.data && (
            <>
              <section>
                <h2 data-testid="health-count" className="font-display text-xl font-bold">{fix.length === 0 ? 'Nothing to fix' : `${fix.length} password${fix.length === 1 ? '' : 's'} to fix`}</h2>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {fix.length === 0 ? 'No weak or reused passwords.' : `Out of ${items.length} logins. The most urgent come first.`}{q.data.checkedExposed ? '' : ' Breaches were not checked.'}
                </p>
              </section>
              <div role="group" aria-label="Show only" className="grid grid-cols-3 gap-2">
                {stats.map(([id, label, n]) => (
                  <button key={id} type="button" data-testid={`health-${id}`} aria-pressed={filter === id} disabled={!n || n === 'Off'} onClick={() => { setFilter(filter === id ? 'all' : id); setShown(LIMIT); }}
                    className="rounded-xl border border-border bg-card p-3 text-left hover:bg-muted disabled:hover:bg-card aria-pressed:bg-muted aria-pressed:shadow-[inset_0_0_0_1.5px_var(--foreground)]">
                    <span className={cn('block font-display text-xl font-bold', n === 'Off' || n === 0 ? 'text-muted-foreground' : id === 'reused' ? 'text-foreground' : 'text-destructive-text')}>{n}</span>
                    <span className="block text-xs font-semibold">{label}</span>
                  </button>
                ))}
              </div>
              {!exposedOn && (
                <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
                  <p className="flex-1 text-xs text-muted-foreground">Check Have I Been Pwned for breached passwords. Only a short hash prefix leaves your browser.</p>
                  <Button variant="outline" size="sm" onClick={() => void patch({ breachCheck: true })}>Turn on</Button>
                </div>
              )}
              {listed.length > 0 && (
                <Group title={filter === 'all' ? 'Fix these first' : `${stats.find((x) => x[0] === filter)![1]} passwords`}>
                  {listed.slice(0, shown).map((i) => <Row key={i.id} item={i} detail={why(i)} bad={isExposed(i) || isWeak(i)} action="Change" onClick={() => edit(i.id)} />)}
                  {listed.length > shown && <Button variant="ghost" size="sm" className="w-full" onClick={() => setShown(shown + LIMIT)}>Show {Math.min(LIMIT, listed.length - shown)} more of {listed.length - shown}</Button>}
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
