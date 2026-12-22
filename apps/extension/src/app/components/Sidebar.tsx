import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { CreditCard, FileText, Folder, FolderOpen, FolderPlus, Globe, IdCard, LayoutList, Lock, Settings2, Shield, SquareTerminal, Star, Trash2, WandSparkles, type LucideIcon } from 'lucide-react';
import { send } from '@/lib/messages';
import { cn } from '@vaulty/ui/lib/utils';
import { cachedHealthQ, listQ } from '../lib/queries';
import { healthIssues } from '../lib/health';
import { TYPE_SCOPES, scopeCounts, type Scope } from '../lib/search';
import { setPlace, setScope, useScope } from '../lib/ui-store';
import { Brand } from './AuthShell';
import { FolderDialog } from './FolderDialog';

const TYPE_ICON: Record<number, LucideIcon> = { 1: Globe, 2: FileText, 3: CreditCard, 4: IdCard, 5: SquareTerminal };

function Item({ icon: Icon, label, count, dot, current, onClick }: { icon: LucideIcon; label: string; count?: number; dot?: boolean; current?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} aria-current={current ? 'page' : undefined} onClick={onClick}
      className={cn('relative flex h-9 w-full shrink-0 items-center gap-2.5 rounded-md px-2.5 text-left text-base max-lg:justify-center',
        current ? 'bg-muted font-semibold' : 'font-medium text-muted-foreground hover:bg-accent hover:text-foreground')}>
      <Icon className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate max-lg:hidden">{label}</span>
      {count !== undefined && <span className={cn('font-mono text-xs tabular-nums max-lg:hidden', dot ? 'rounded-xs bg-destructive-soft px-1.5 text-destructive-text' : 'text-muted-foreground')}>{count}</span>}
      {dot && <span aria-hidden className="absolute right-2 top-2 size-2 rounded-full bg-destructive lg:hidden" />}
    </button>
  );
}

const Label = ({ children }: { children: React.ReactNode }) => <div className="flex h-8 shrink-0 items-end justify-between px-2.5 pb-1 text-xs text-muted-foreground max-lg:invisible max-lg:h-3">{children}</div>;

/** Navigation of the full tab. Collapses to icons in a narrow window. */
export function Sidebar() {
  const nav = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const scope = useScope();
  const { data } = useQuery(listQ);
  const health = useQuery(cachedHealthQ);
  const counts = useMemo(() => scopeCounts(data?.items ?? []), [data]);
  const issues = healthIssues(health.data?.items ?? []);
  const [folder, setFolder] = useState<{ id: string | null; name: string } | null>(null);
  const inVault = !['/generate', '/health', '/settings'].includes(path);
  const go = (to: '/' | '/generate' | '/health' | '/settings') => void nav({ to });
  const show = (id: Scope) => { setScope(id); setPlace({ query: '' }); go('/'); };
  const scopeItem = (id: Scope, label: string, icon: LucideIcon) => (
    <Item key={id} icon={icon} label={label} count={counts.get(id) ?? 0} current={inVault && scope === id} onClick={() => show(id)} />
  );
  return (
    <nav aria-label="Sections" className="flex w-14 shrink-0 flex-col border-r border-border bg-panel lg:w-56">
      <div className="flex h-14 shrink-0 items-center gap-2.5 px-3">
        <Brand size={32} /><span className="font-display text-lg font-bold max-lg:hidden">Vaulty</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-3">
        {scopeItem('all', 'All items', LayoutList)}
        {scopeItem('favorites', 'Favorites', Star)}
        <Label>Types</Label>
        {TYPE_SCOPES.filter((t) => counts.has(t.id)).map((t) => scopeItem(t.id, t.label, TYPE_ICON[t.type]!))}
        <Label>
          Folders
          <button type="button" aria-label="New folder" title="New folder" onClick={() => setFolder({ id: null, name: '' })} className="-mb-1 inline-flex size-6 items-center justify-center rounded-xs hover:bg-accent hover:text-foreground"><FolderPlus className="size-3.5" /></button>
        </Label>
        {data?.folders.map((f) => scopeItem(`folder:${f.id}`, f.name, scope === `folder:${f.id}` ? FolderOpen : Folder))}
        {scopeItem('nofolder', 'No folder', Folder)}
        <Label>Tools</Label>
        <Item icon={Shield} label="Health" count={issues || undefined} dot={issues > 0} current={path === '/health'} onClick={() => go('/health')} />
        <Item icon={WandSparkles} label="Generator" current={path === '/generate'} onClick={() => go('/generate')} />
        {scopeItem('trash', 'Trash', Trash2)}
      </div>
      <div className="flex shrink-0 flex-col gap-0.5 border-t border-border p-2">
        <Item icon={Settings2} label="Settings" current={path === '/settings'} onClick={() => go('/settings')} />
        <Item icon={Lock} label="Lock vault" onClick={() => void send({ t: 'lock' })} />
      </div>
      <FolderDialog state={folder} onClose={() => setFolder(null)} onDeleted={() => setScope('all')} />
    </nav>
  );
}
