import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useDebouncedValue } from '@tanstack/react-pacer';
import { useHotkey } from '@tanstack/react-hotkeys';
import { ChevronDown, FileText, FolderPlus, CreditCard, IdCard, Inbox, KeyRound, Lock, MoreHorizontal, PanelRight, Pencil, Plus, RefreshCw, Search, SearchX, Star, Trash2 } from 'lucide-react';
import { send } from '@/lib/messages';
import type { Settings } from '@/lib/storage';
import { Button } from '@vaulty/ui/primitives/button';
import { Input } from '@vaulty/ui/primitives/input';
import { Skeleton } from '@vaulty/ui/primitives/skeleton';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@vaulty/ui/primitives/dropdown-menu';
import { cn } from '@vaulty/ui/lib/utils';
import { listQ, settingsQ } from '../lib/queries';
import { setScope, useScope } from '../lib/ui-store';
import { TYPE_SCOPES, applyScope, makeSearch, scopeLabel, type Scope } from '../lib/search';
import { typeLabel } from '../lib/format';
import { ItemIcon } from '../components/ItemIcon';
import { toast } from '../components/toast';
import { useWidth } from '../components/useWidth';
import { DetailPane } from './Detail';
import { Editor } from './Editor';
import { DELETE_MARK, FolderDialog } from '../components/FolderDialog';

const ROW = 48;
const WIDE = 560;

function ScopeMenu({ scope, setScope }: { scope: Scope; setScope: (s: Scope) => void }) {
  const { data } = useQuery(listQ);
  const live = (data?.items ?? []).filter((i) => !i.deleted);
  const count = (s: Scope) => applyScope(data?.items ?? [], s).length;
  const folders = data?.folders ?? [];
  const Row = ({ id, label }: { id: Scope; label: string }) => (
    <DropdownMenuRadioItem value={id} className="justify-between">
      <span>{label}</span><span className="text-muted-foreground text-xs tabular-nums">{count(id)}</span>
    </DropdownMenuRadioItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="-ml-1 h-7 gap-1 px-2 text-[13px] font-semibold" />}>
        {scopeLabel(scope, folders)}<ChevronDown className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuRadioGroup value={scope} onValueChange={(v) => setScope(v as Scope)}>
          <DropdownMenuRadioItem value="all" className="justify-between"><span>All items</span><span className="text-muted-foreground text-xs tabular-nums">{live.length}</span></DropdownMenuRadioItem>
          <Row id="favorites" label="Favorites" />
          <DropdownMenuSeparator />
          <DropdownMenuGroup><DropdownMenuLabel>Types</DropdownMenuLabel>
            {TYPE_SCOPES.filter((t) => count(t.id) > 0 || scope === t.id).map((t) => <Row key={t.id} id={t.id} label={t.label} />)}
          </DropdownMenuGroup>
          {folders.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup><DropdownMenuLabel>Folders</DropdownMenuLabel>
                {folders.map((f) => <Row key={f.id} id={`folder:${f.id}`} label={f.name} />)}
                <Row id="nofolder" label="No folder" />
              </DropdownMenuGroup>
            </>
          )}
          <DropdownMenuSeparator />
          <Row id="trash" label="Trash" />
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NewMenu() {
  const nav = useNavigate();
  const go = (type: number) => void nav({ to: '/new/$type', params: { type: String(type) } });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button size="sm" className="h-8 gap-1 px-2.5" aria-label="New item" />}><Plus />New</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem onClick={() => go(1)}><KeyRound />Login</DropdownMenuItem>
        <DropdownMenuItem onClick={() => go(2)}><FileText />Secure note</DropdownMenuItem>
        <DropdownMenuItem onClick={() => go(3)}><CreditCard />Card</DropdownMenuItem>
        <DropdownMenuItem onClick={() => go(4)}><IdCard />Identity</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MainMenu({ onSync, syncing, onNewFolder }: { onSync: () => void; syncing: boolean; onNewFolder: () => void }) {
  const qc = useQueryClient();
  const { data: s } = useQuery(settingsQ);
  const patch = async (p: Partial<Settings>) => { await send({ t: 'setSettings', patch: p }); await qc.invalidateQueries({ queryKey: ['settings'] }); };
  const sidePanel = async () => {
    const w = await chrome.windows.getCurrent();
    await chrome.sidePanel.open({ windowId: w.id! });
    window.close();
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Menu" title="Menu" />}><MoreHorizontal /></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onClick={onSync}><RefreshCw className={cn(syncing && 'animate-spin')} />Sync now</DropdownMenuItem>
        <DropdownMenuItem onClick={onNewFolder}><FolderPlus />New folder…</DropdownMenuItem>
        <DropdownMenuItem onClick={() => void sidePanel()}><PanelRight />Open in side panel</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Theme</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={s?.theme ?? 'system'} onValueChange={(v) => void patch({ theme: v as Settings['theme'] })}>
            <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Toolbar button opens</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={s?.surface ?? 'popup'} onValueChange={(v) => void patch({ surface: v as Settings['surface'] })}>
            <DropdownMenuRadioItem value="popup">Popup</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="sidepanel">Side panel</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void send({ t: 'lock' })}><Lock />Lock vault</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Vault({ id, mode = 'view', newType }: { id?: string; mode?: 'view' | 'edit' | 'new'; newType?: number }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const root = useRef<HTMLDivElement>(null);
  const wide = useWidth(root) >= WIDE;
  const { data, isPending, isError, error } = useQuery(listQ);
  const [raw, setRaw] = useState('');
  const [query] = useDebouncedValue(raw, { wait: 90 });
  const scope = useScope();
  const [syncing, setSyncing] = useState(false);
  const [narrowActive, setNarrowActive] = useState(0);
  const [folderDlg, setFolderDlg] = useState<null | { id: string | null; name: string }>(null);
  const editing = mode !== 'view';
  const input = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const scoped = useMemo(() => applyScope(data?.items ?? [], scope), [data, scope]);
  const search = useMemo(() => makeSearch(scoped), [scoped]);
  const rows = useMemo(() => search(query), [search, query]);

  // Wide: the open item is the selection (falls back to the first row). Narrow: a local highlight.
  const detailId = wide ? (editing ? id : rows.some((r) => r.id === id) ? id : rows[0]?.id) : id;
  const active = wide ? Math.max(0, rows.findIndex((r) => r.id === (id ?? detailId))) : Math.min(narrowActive, Math.max(0, rows.length - 1));

  const virt = useVirtualizer({ count: rows.length, getScrollElement: () => scroller.current, estimateSize: () => ROW, overscan: 8 });
  useEffect(() => { if (rows.length) virt.scrollToIndex(active); }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setNarrowActive(0); scroller.current?.scrollTo({ top: 0 }); }, [query, scope]);

  const openItem = (i: number, replace = false) => {
    const r = rows[i];
    if (r) void nav({ to: '/item/$id', params: { id: r.id }, replace });
  };
  const move = (next: number) => {
    const n = Math.max(0, Math.min(next, rows.length - 1));
    if (wide) openItem(n, true); else setNarrowActive(n);
  };
  useHotkey('/', (e) => { e.preventDefault(); input.current?.focus(); });

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(active - 1); }
    else if (e.key === 'Enter' && !wide) { e.preventDefault(); openItem(active); }
    else if (e.key === 'Escape' && raw) { e.preventDefault(); setRaw(''); }
  }

  async function sync() {
    setSyncing(true);
    try { await send({ t: 'sync' }); await qc.invalidateQueries(); toast('Vault synced'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Sync failed'); }
    finally { setSyncing(false); }
  }

  const showList = wide || (!id && !editing);
  const showDetail = wide || !!id || editing;

  return (
    <div ref={root} className="flex h-full flex-col" onKeyDown={onKey}>
      <header className="border-border flex h-12 shrink-0 items-center gap-2 border-b px-3">
        <div className="relative max-w-md flex-1">
          <Search size={14} className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2" />
          <Input ref={input} autoFocus value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="Search vault"
            aria-label="Search vault" className="bg-muted/50 h-8 border-transparent pl-8 focus-visible:bg-background" role="combobox" aria-expanded aria-controls="vault-list" />
          {!raw && <kbd className="text-muted-foreground pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 font-mono text-[10px]">/</kbd>}
        </div>
        <div className="flex-1" />
        {data && <NewMenu />}
        <MainMenu onSync={sync} syncing={syncing} onNewFolder={() => setFolderDlg({ id: null, name: '' })} />
      </header>

      <div className="flex min-h-0 flex-1">
        {showList && (
          <section aria-label="Items" className={cn('border-border flex min-h-0 flex-col', wide ? 'w-[260px] shrink-0 border-r' : 'flex-1')}>
            <div className="flex h-9 shrink-0 items-center justify-between px-3">
              {data ? <ScopeMenu scope={scope} setScope={setScope} /> : <Skeleton className="h-4 w-20" />}
              <span className="flex items-center gap-1">
                {scope.startsWith('folder:') && (
                  <>
                    <Button variant="ghost" size="icon-xs" aria-label="Rename folder" onClick={() => setFolderDlg({ id: scope.slice(7), name: scopeLabel(scope, data?.folders ?? []) })}><Pencil /></Button>
                    <Button variant="ghost" size="icon-xs" aria-label="Delete folder" onClick={() => setFolderDlg({ id: scope.slice(7), name: DELETE_MARK })}><Trash2 /></Button>
                  </>
                )}
                <span className="text-muted-foreground text-[11px] tabular-nums">{data ? rows.length : ''}</span>
              </span>
            </div>
            <div ref={scroller} id="vault-list" role="listbox" aria-label="Vault items" className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5">
              {isPending && Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="flex items-center gap-2.5 px-2" style={{ height: ROW }}>
                  <Skeleton className="size-8 rounded-lg" />
                  <div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-2/5" /><Skeleton className="h-2.5 w-3/5" /></div>
                </div>
              ))}
              {isError && <p role="alert" className="text-destructive p-3 text-sm">{error.message}</p>}
              {data && rows.length === 0 && (
                <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
                  {query ? <SearchX size={20} /> : <Inbox size={20} />}
                  <p className="text-foreground text-[13px] font-medium">{query ? 'No matches' : scope === 'trash' ? 'Trash is empty' : 'Nothing here yet'}</p>
                  <p className="text-xs">{query ? `Nothing found for "${query}".` : 'Items you save will show up here.'}</p>
                </div>
              )}
              {rows.length > 0 && (
                <div style={{ height: virt.getTotalSize(), position: 'relative' }}>
                  {virt.getVirtualItems().map((v) => {
                    const it = rows[v.index]!;
                    const sub = it.username || it.hosts[0] || typeLabel(it.type);
                    const sel = v.index === active && (wide || narrowActive === v.index);
                    return (
                      <div key={it.id} role="option" aria-selected={sel} id={`row-${it.id}`}
                        onClick={() => openItem(v.index, wide)} onMouseMove={() => !wide && v.index !== narrowActive && setNarrowActive(v.index)}
                        className={cn('absolute inset-x-0 flex cursor-default items-center gap-2.5 rounded-lg px-2 transition-colors', sel ? 'bg-accent' : 'hover:bg-muted/60')}
                        style={{ height: v.size, transform: `translateY(${v.start}px)` }}>
                        <ItemIcon type={it.type} name={it.name} size={32} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px] leading-tight font-medium">{it.name}</div>
                          <div className="text-muted-foreground truncate text-xs">{sub}</div>
                        </div>
                        {it.favorite && <Star size={11} className="fill-warning text-warning shrink-0" />}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}
        {showDetail && (
          <section aria-label="Item details" className="min-h-0 min-w-0 flex-1">
            {mode === 'new'
              ? <Editor type={newType} />
              : mode === 'edit' && id
              ? <Editor id={id} />
              : detailId
              ? <DetailPane key={detailId} id={detailId} onBack={wide ? undefined : () => void nav({ to: '/' })} />
              : <div className="text-muted-foreground grid h-full place-items-center text-[13px]">{data ? 'Select an item' : ''}</div>}
          </section>
        )}
      </div>
      <FolderDialog state={folderDlg} onClose={() => setFolderDlg(null)} onDeleted={() => setScope('all')} />
    </div>
  );
}
