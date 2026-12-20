import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useDebouncedValue } from '@tanstack/react-pacer';
import { useHotkey } from '@tanstack/react-hotkeys';
import { Lock, RefreshCw, Search, Star, Settings as Cog, SearchX, Inbox } from 'lucide-react';
import { send } from '@/lib/messages';
import { Button } from '@vaulty/ui/primitives/button';
import { Input } from '@vaulty/ui/primitives/input';
import { Skeleton } from '@vaulty/ui/primitives/skeleton';
import { cn } from '@vaulty/ui/lib/utils';
import { listQ } from '../lib/queries';
import { FILTERS, applyFilter, makeSearch, type Filter } from '../lib/search';
import { typeLabel } from '../lib/format';
import { ItemIcon } from '../components/ItemIcon';
import { toast } from '../components/toast';

const ROW = 52;

export function VaultList() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { data, isPending, isError, error } = useQuery(listQ);
  const [raw, setRaw] = useState('');
  const [query] = useDebouncedValue(raw, { wait: 90 });
  const [filter, setFilter] = useState<Filter>('all');
  const [folder, setFolder] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => applyFilter(data?.items ?? [], filter, folder), [data, filter, folder]);
  const search = useMemo(() => makeSearch(filtered), [filtered]);
  const rows = useMemo(() => search(query), [search, query]);

  const virt = useVirtualizer({ count: rows.length, getScrollElement: () => scroller.current, estimateSize: () => ROW, overscan: 8 });
  useEffect(() => { setActive(0); scroller.current?.scrollTo({ top: 0 }); }, [query, filter, folder]);
  useEffect(() => { if (rows.length) virt.scrollToIndex(Math.min(active, rows.length - 1)); }, [active]); // eslint-disable-line

  const open = (i: number) => { const r = rows[i]; if (r) void nav({ to: '/item/$id', params: { id: r.id } }); };
  useHotkey('/', (e) => { e.preventDefault(); input.current?.focus(); });

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, rows.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); open(active); }
    else if (e.key === 'Escape' && raw) { e.preventDefault(); setRaw(''); }
  }

  async function sync() {
    setSyncing(true);
    try { await send({ t: 'sync' }); await qc.invalidateQueries(); toast('Vault synced'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Sync failed'); }
    finally { setSyncing(false); }
  }
  const lock = () => void send({ t: 'lock' });
  const counts = useMemo(() => ({ trash: (data?.items ?? []).filter((i) => i.deleted).length }), [data]);

  return (
    <div className="flex h-full flex-col" onKeyDown={onKey}>
      <header className="flex shrink-0 items-center gap-1.5 px-3 pt-3 pb-2">
        <div className="relative flex-1">
          <Search size={14} className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2" />
          <Input ref={input} autoFocus value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="Search vault"
            aria-label="Search vault" className="h-8 pl-8" role="combobox" aria-expanded aria-controls="vault-list" />
          {!raw && <kbd className="text-muted-foreground border-border pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border px-1 font-mono text-[10px]">/</kbd>}
        </div>
        <Button variant="ghost" size="icon" aria-label="Sync" title="Sync" onClick={sync}><RefreshCw className={cn(syncing && 'animate-spin')} /></Button>
        <Button variant="ghost" size="icon" aria-label="Settings" title="Settings" onClick={() => void chrome.runtime.openOptionsPage()}><Cog /></Button>
        <Button variant="ghost" size="icon" aria-label="Lock" title="Lock vault" onClick={lock}><Lock /></Button>
      </header>

      <nav aria-label="Filters" className="flex shrink-0 gap-1 overflow-x-auto px-3 pb-2 [scrollbar-width:none]">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" onClick={() => setFilter(f.id)} aria-pressed={filter === f.id}
            className={cn('shrink-0 rounded-full px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
              filter === f.id ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
            {f.label}{f.id === 'trash' && counts.trash ? ` ${counts.trash}` : ''}
          </button>
        ))}
      </nav>

      {data && data.folders.length > 0 && filter !== 'trash' && (
        <div className="flex shrink-0 gap-1 overflow-x-auto px-3 pb-2 [scrollbar-width:none]">
          {[{ id: null as string | null, name: 'All folders' }, ...data.folders.map((f) => ({ id: f.id as string | null, name: f.name })), { id: '' as string | null, name: 'No folder' }].map((f) => (
            <button key={String(f.id)} type="button" onClick={() => setFolder(f.id)} aria-pressed={folder === f.id}
              className={cn('shrink-0 rounded-md px-2 py-0.5 text-[11px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                folder === f.id ? 'bg-accent text-accent-foreground font-medium' : 'text-muted-foreground hover:text-foreground')}>{f.name}</button>
          ))}
        </div>
      )}

      <div ref={scroller} id="vault-list" role="listbox" aria-label="Vault items" className="border-border min-h-0 flex-1 overflow-y-auto border-t">
        {isPending && Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-3" style={{ height: ROW }}>
            <Skeleton className="size-8 rounded-lg" />
            <div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-2/5" /><Skeleton className="h-2.5 w-3/5" /></div>
          </div>
        ))}
        {isError && <p role="alert" className="text-destructive p-4 text-sm">{error.message}</p>}
        {data && rows.length === 0 && (
          <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            {query ? <SearchX size={22} /> : <Inbox size={22} />}
            <p className="text-sm font-medium text-foreground">{query ? 'No matches' : filter === 'trash' ? 'Trash is empty' : 'Nothing here yet'}</p>
            <p className="text-xs">{query ? `Nothing found for "${query}".` : 'Items you save will show up here.'}</p>
          </div>
        )}
        {rows.length > 0 && (
          <div style={{ height: virt.getTotalSize(), position: 'relative' }}>
            {virt.getVirtualItems().map((v) => {
              const it = rows[v.index]!;
              const sub = it.username || it.hosts[0] || typeLabel(it.type);
              return (
                <div key={it.id} role="option" aria-selected={v.index === active} id={`row-${it.id}`}
                  onClick={() => open(v.index)} onMouseMove={() => v.index !== active && setActive(v.index)}
                  className={cn('absolute inset-x-0 flex cursor-default items-center gap-3 px-3 transition-colors', v.index === active && 'bg-accent')}
                  style={{ height: v.size, transform: `translateY(${v.start}px)` }}>
                  <ItemIcon type={it.type} name={it.name} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium">{it.name}</div>
                    <div className="text-muted-foreground truncate text-xs">{sub}</div>
                  </div>
                  {it.favorite && <Star size={12} className="fill-warning text-warning shrink-0" />}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <footer className="text-muted-foreground border-border flex h-7 shrink-0 items-center justify-between border-t px-3 text-[11px]">
        <span>{rows.length} {rows.length === 1 ? 'item' : 'items'}</span>
        <span className="flex gap-2"><span><kbd className="font-mono">↑↓</kbd> navigate</span><span><kbd className="font-mono">↵</kbd> open</span></span>
      </footer>
    </div>
  );
}
