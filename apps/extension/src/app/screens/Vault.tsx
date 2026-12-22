import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useDebouncedValue } from '@tanstack/react-pacer';
import { useHotkey } from '@tanstack/react-hotkeys';
import { ChevronDown, Copy, Inbox, Lock, PanelLeft, Pencil, Search, SearchX, Star, Trash2, User } from 'lucide-react';
import { send, type ListItem } from '@/lib/messages';
import type { CipherView } from '@vaulty/core/vault/types';
import { Button } from '@vaulty/ui/primitives/button';
import { Badge } from '@vaulty/ui/primitives/badge';
import { Skeleton } from '@vaulty/ui/primitives/skeleton';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@vaulty/ui/primitives/dropdown-menu';
import { cn } from '@vaulty/ui/lib/utils';
import { cachedHealthQ, listQ, siteQ, statusQ } from '../lib/queries';
import { setScope, setSort, useScope, useSort, type Sort } from '../lib/ui-store';
import { TYPE_SCOPES, applyScope, makeSearch, scopeLabel, type Scope } from '../lib/search';
import { typeLabel } from '../lib/format';
import { useWide } from '../lib/use-wide';
import { useCopy, useSettings } from '../lib/use-settings';
import { isExposed, isReused, isWeak } from '../lib/health';
import { ItemIcon } from '../components/ItemIcon';
import { toast } from '../components/toast';
import { Brand } from '../components/AuthShell';
import { Shell } from '../components/Shell';
import { NewItemSheet } from '../components/NewItemSheet';
import { DELETE_MARK, FolderDialog } from '../components/FolderDialog';
import { SiteMatchCard } from '../components/vaulty/site-match-card';
import { VaultRow } from '../components/vaulty/vault-row';
import { useTotp } from '../components/use-totp';
import { DetailPane, fillOnSite } from './Detail';
import { Editor } from './Editor';

const ROW = 52;

function ScopeMenu({ onNewFolder, onSync }: { onNewFolder: () => void; onSync: () => void }) {
  const scope = useScope();
  const sort = useSort();
  const { data } = useQuery(listQ);
  const items = data?.items ?? [];
  const folders = data?.folders ?? [];
  const Row = ({ id, label }: { id: Scope; label: string }) => (
    <DropdownMenuRadioItem value={id} className="justify-between">
      <span className="truncate">{label}</span><span className="text-xs tabular-nums text-muted-foreground">{applyScope(items, id).length}</span>
    </DropdownMenuRadioItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" aria-label="Choose what to show" className="flex min-w-0 items-center gap-1 font-display text-[17px] font-bold" />}>
        <span className="truncate">{scopeLabel(scope, folders)}</span><ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuRadioGroup value={scope} onValueChange={(v) => setScope(v as Scope)}>
          <Row id="all" label="All items" />
          <Row id="favorites" label="Favorites" />
          <DropdownMenuSeparator />
          <DropdownMenuGroup><DropdownMenuLabel>Types</DropdownMenuLabel>
            {TYPE_SCOPES.filter((t) => applyScope(items, t.id).length > 0 || scope === t.id).map((t) => <Row key={t.id} id={t.id} label={t.label} />)}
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
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={sort} onValueChange={(v) => setSort(v as Sort)}>
          <DropdownMenuRadioItem value="name">Sort by name</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="recent">Recently updated</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        {scope.startsWith('folder:') && (
          <>
            <DropdownMenuItem onClick={() => setTimeout(() => window.dispatchEvent(new CustomEvent('vaulty:folder', { detail: 'rename' })))}><Pencil />Rename folder</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setTimeout(() => window.dispatchEvent(new CustomEvent('vaulty:folder', { detail: 'delete' })))}><Trash2 />Delete folder</DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem onClick={onNewFolder}>New folder…</DropdownMenuItem>
        <DropdownMenuItem onClick={onSync}>Sync now</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const ago = (at: number) => {
  const min = Math.floor((Date.now() - at) / 60_000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.floor(min / 60)} h ago` : `${Math.floor(min / 1440)} d ago`;
};

function SyncStatus({ onSync }: { onSync: () => Promise<void> }) {
  const { data } = useQuery(statusQ);
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const { at, error } = data.sync;
  const old = Date.now() - at > 24 * 60 * 60_000;
  const label = busy ? 'Syncing' : error ? 'Sync failed' : old ? `Synced ${ago(at)}` : 'Synced';
  return (
    <button type="button" aria-label="Sync now" title={error ?? `Synced ${ago(at)}. Click to sync now.`} disabled={busy}
      onClick={() => { setBusy(true); void onSync().finally(() => setBusy(false)); }}
      className="flex h-6 shrink-0 items-center gap-1.5 rounded-xs px-1 text-xs text-muted-foreground hover:text-foreground">
      <span aria-hidden className={cn('size-1.5 rounded-full', busy ? 'animate-pulse bg-muted-foreground' : error ? 'bg-destructive' : old ? 'bg-[#D99A1B]' : 'bg-success')} />{label}
    </button>
  );
}

function Chips() {
  const scope = useScope();
  const { data } = useQuery(listQ);
  const items = data?.items ?? [];
  const chips: [Scope, string][] = [
    ['all', 'All'], ['favorites', 'Favorites'], ['type:1', 'Logins'], ['type:3', 'Cards'], ['type:2', 'Notes'], ['type:4', 'Identities'],
    ...(data?.folders ?? []).map((f): [Scope, string] => [`folder:${f.id}`, f.name]),
  ];
  return (
    <div role="group" aria-label="Filters" className="flex shrink-0 gap-1.5 overflow-x-auto px-3.5 py-1 [scrollbar-width:none]">
      {chips.filter(([id]) => id === 'all' || id === scope || applyScope(items, id).length > 0).map(([id, label]) => (
        <button key={id} type="button" aria-pressed={scope === id} onClick={() => setScope(id)}
          className={cn('flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium',
            scope === id ? 'border-primary bg-primary font-semibold text-primary-foreground' : 'border-input hover:bg-accent')}>
          {label}{id === 'all' && <span className={cn('text-[11px] tabular-nums', scope === id ? 'text-brand-on-primary' : 'text-muted-foreground')}>{applyScope(items, 'all').length}</span>}
        </button>
      ))}
    </div>
  );
}

function SiteCard({ item, host, matches, onOpen }: { item: ListItem; host: string; matches: number; onOpen: () => void }) {
  const copy = useCopy();
  const { info, remaining } = useTotp(item.hasTotp && !item.reprompt ? item.id : null);
  async function copyPassword() {
    const c = await send<CipherView>({ t: 'cipher', id: item.id });
    await copy(c.login?.password ?? '', 'Password');
  }
  return (
    <div className="px-3.5 pb-2 pt-2.5">
      <SiteMatchCard host={host} matches={matches} name={item.name} username={item.username} favorite={item.favorite} totp={info?.code} remaining={remaining}
        onOpen={onOpen} onFill={() => (item.reprompt ? onOpen() : void fillOnSite(item.id))} onCopyPassword={() => (item.reprompt ? onOpen() : void copyPassword())} onCopyCode={() => info && void copy(info.code, 'Code')} />
    </div>
  );
}

function RowActions({ item }: { item: ListItem }) {
  const copy = useCopy();
  if (item.type !== 1 || item.deleted || item.reprompt) return null;
  const btn = 'inline-flex size-7 items-center justify-center rounded-[8px] hover:bg-foreground/10';
  const run = (e: React.MouseEvent, what: 'username' | 'password') => {
    e.stopPropagation();
    void send<CipherView>({ t: 'cipher', id: item.id }).then((c) => copy(c.login?.[what] ?? '', what === 'username' ? 'Username' : 'Password'));
  };
  return (
    <>
      {item.username && <button type="button" className={btn} aria-label={`Copy username of ${item.name}`} title="Copy username" onClick={(e) => run(e, 'username')}><User className="size-3.5" /></button>}
      <button type="button" className={btn} aria-label={`Copy password of ${item.name}`} title="Copy password" onClick={(e) => run(e, 'password')}><Copy className="size-3.5" /></button>
    </>
  );
}

export function Vault({ id, mode = 'view', newType }: { id?: string; mode?: 'view' | 'edit' | 'new'; newType?: number }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const wide = useWide();
  const { settings, patch } = useSettings();
  const { data, isPending, isError, error } = useQuery(listQ);
  const site = useQuery(siteQ);
  const health = useQuery(cachedHealthQ);
  const [raw, setRaw] = useState('');
  const [query] = useDebouncedValue(raw, { wait: 90 });
  const scope = useScope();
  const sort = useSort();
  const [narrowActive, setNarrowActive] = useState(0);
  const [keyboard, setKeyboard] = useState(false);
  const [folderDlg, setFolderDlg] = useState<null | { id: string | null; name: string }>(null);
  const [newOpen, setNewOpen] = useState(false);
  const editing = mode !== 'view';
  const input = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const scoped = useMemo(() => applyScope(data?.items ?? [], scope), [data, scope]);
  const search = useMemo(() => makeSearch(scoped, sort), [scoped, sort]);
  const rows = useMemo(() => search(query), [search, query]);
  const risk = useMemo(() => new Map((health.data?.items ?? []).map((i) => [i.id, i])), [health.data]);
  const matches = useMemo(() => (site.data?.ids ?? []).flatMap((x) => data?.items.find((i) => i.id === x) ?? []), [site.data, data]);

  // Wide: the open item is the selection (falls back to the first row). Narrow: a local highlight.
  const detailId = wide ? (editing ? id : rows.some((r) => r.id === id) ? id : rows[0]?.id) : id;
  const active = wide ? Math.max(0, rows.findIndex((r) => r.id === (id ?? detailId))) : Math.min(narrowActive, Math.max(0, rows.length - 1));

  const virt = useVirtualizer({ count: rows.length, getScrollElement: () => scroller.current, estimateSize: () => ROW, overscan: 12 });
  useEffect(() => { setNarrowActive(0); scroller.current?.scrollTo({ top: 0 }); }, [query, scope, sort]);

  useEffect(() => {
    const onFolder = (e: Event) => {
      if (!scope.startsWith('folder:')) return;
      const what = (e as CustomEvent<string>).detail;
      setFolderDlg({ id: scope.slice(7), name: what === 'delete' ? DELETE_MARK : scopeLabel(scope, data?.folders ?? []) });
    };
    window.addEventListener('vaulty:folder', onFolder);
    return () => window.removeEventListener('vaulty:folder', onFolder);
  }, [scope, data]);

  const openItem = (itemId: string, replace = false) => void nav({ to: '/item/$id', params: { id: itemId }, replace });
  const move = (next: number) => {
    const n = Math.max(0, Math.min(next, rows.length - 1));
    virt.scrollToIndex(n);
    setKeyboard(true);
    if (!wide) setNarrowActive(n);
    else if (rows[n]) openItem(rows[n].id, true);
  };
  useHotkey('/', (e) => { e.preventDefault(); input.current?.focus(); });

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(active - 1); }
    else if (e.key === 'Enter' && !wide && e.target === input.current) { e.preventDefault(); const r = rows[active]; if (r) openItem(r.id); }
    else if (e.key === 'Escape' && raw) { e.preventDefault(); setRaw(''); }
  }

  async function sync() {
    try { await send({ t: 'sync' }); await qc.invalidateQueries(); toast('Vault synced'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Sync failed'); }
  }

  const badge = (itemId: string) => {
    const r = risk.get(itemId);
    if (!r) return null;
    if (isExposed(r)) return <Badge variant="danger">Exposed</Badge>;
    if (isWeak(r)) return <Badge variant="weak">Weak</Badge>;
    if (isReused(r)) return <Badge variant="muted">Reused</Badge>;
    return null;
  };

  const newSheet = <NewItemSheet open={newOpen} onOpenChange={setNewOpen} onNewFolder={() => setFolderDlg({ id: null, name: '' })} />;
  const folderDialog = <FolderDialog state={folderDlg} onClose={() => setFolderDlg(null)} onDeleted={() => setScope('all')} />;

  const pane = mode === 'new' ? <Editor type={newType} />
    : mode === 'edit' && id ? <Editor key={id} id={id} />
    : detailId ? <DetailPane key={detailId} id={detailId} onBack={wide ? undefined : () => void nav({ to: '/' })} />
    : <div className="grid h-full place-items-center text-muted-foreground">{data ? 'Select an item' : ''}</div>;

  // Narrow: detail and editor take the whole popup, without the bottom bar.
  if (!wide && (id || editing)) {
    return <Shell section="vault" hideNav><section aria-label="Item details" className="min-h-0 flex-1">{pane}</section></Shell>;
  }

  return (
    <Shell section="vault">
      <div className="flex min-h-0 min-w-0 flex-1">
        <section aria-label="Items" onKeyDown={onKey} className={cn('flex min-h-0 flex-col', wide ? 'w-[292px] shrink-0 border-r border-border' : 'min-w-0 flex-1')}>
          <header className="flex shrink-0 items-center gap-2 px-3.5 pb-2 pt-3">
            {!wide && <Brand />}
            <ScopeMenu onNewFolder={() => setFolderDlg({ id: null, name: '' })} onSync={() => void sync()} />
            <SyncStatus onSync={sync} />
            <span className="flex-1" />
            {!wide && (
              <>
                {settings && <Button variant="ghost" size="icon" aria-label="Use two panes" title="Two panes" onClick={() => void patch({ twoPane: true })}><PanelLeft /></Button>}
                <Button variant="ghost" size="icon" aria-label="Lock vault" title="Lock" onClick={() => void send({ t: 'lock' })}><Lock /></Button>
              </>
            )}
            {newSheet}
          </header>
          <div className="px-3.5 pb-1">
            <div className="field-focus flex h-10 items-center gap-2 rounded-lg border border-input bg-card pl-3 pr-2">
              <Search className="size-3.5 shrink-0 text-muted-foreground" />
              <input ref={input} autoFocus value={raw} onChange={(e) => setRaw(e.target.value)} placeholder={data ? `Search ${scoped.length} item${scoped.length === 1 ? '' : 's'}` : 'Search'}
                aria-label="Search vault" role="combobox" aria-expanded aria-controls="vault-list" className="h-full min-w-0 flex-1 bg-transparent text-[13.5px] outline-none" />
              {!raw && <kbd className="rounded-xs border border-border px-1.5 font-mono text-[11px] text-muted-foreground">/</kbd>}
            </div>
          </div>
          {!raw && matches[0] && scope === 'all' && (wide
            ? <p className="px-4 pb-1 pt-2 text-[11.5px] font-semibold text-muted-foreground">On {site.data!.host}</p>
            : <SiteCard item={matches[0]} host={site.data!.host} matches={matches.length} onOpen={() => openItem(matches[0]!.id)} />)}
          {wide && !raw && scope === 'all' && matches.length > 0 && (
            <div className="px-2 pb-1">
              {matches.slice(0, 3).map((m) => (
                <VaultRow key={m.id} data-testid="site-row" style={{ height: ROW }} tile={<ItemIcon type={m.type} name={m.name} emphasis />} title={m.name} subtitle={m.username}
                  selected={m.id === detailId} onClick={() => openItem(m.id, true)} />
              ))}
            </div>
          )}
          <Chips />
          <div ref={scroller} id="vault-list" role="listbox" aria-label="Vault items" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-1 [contain:strict]">
            {isPending && Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="flex items-center gap-[11px] px-2" style={{ height: ROW }}>
                <Skeleton className="size-9 rounded-md" />
                <div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-2/5" /><Skeleton className="h-2.5 w-3/5" /></div>
              </div>
            ))}
            {isError && <p role="alert" className="p-3 text-destructive-text">{error.message}</p>}
            {data && rows.length === 0 && (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-muted-foreground">
                {query ? <SearchX className="size-5" /> : <Inbox className="size-5" />}
                <p className="font-semibold text-foreground">{query ? 'No matches' : scope === 'trash' ? 'Trash is empty' : 'Nothing here yet'}</p>
                <p className="text-xs">{query ? `Nothing found for "${query}".` : 'Items you save will show up here.'}</p>
              </div>
            )}
            {rows.length > 0 && (
              <div style={{ height: virt.getTotalSize(), position: 'relative' }}>
                {virt.getVirtualItems().map((v) => {
                  const it = rows[v.index]!;
                  const sel = v.index === active;
                  return (
                    <VaultRow key={it.id} id={`row-${it.id}`} role="option" aria-selected={sel} tabIndex={-1}
                      className="absolute inset-x-0 top-0" style={{ height: v.size, transform: `translateY(${v.start}px)` }}
                      tile={<ItemIcon type={it.type} name={it.name} />}
                      title={<>{it.name}{it.favorite && <Star className="mb-0.5 ml-1 inline size-3 fill-current text-[#D99A1B]" aria-label="Favorite" />}</>}
                      subtitle={it.username || it.hosts[0] || typeLabel(it.type)}
                      actions={<RowActions item={it} />} badge={badge(it.id)}
                      selected={sel && (wide || !!raw || keyboard)}
                      onClick={() => openItem(it.id, wide)} onPointerDown={() => setKeyboard(false)} />
                  );
                })}
              </div>
            )}
          </div>
        </section>
        {wide && (
          <section aria-label="Item details" className="relative min-h-0 min-w-0 flex-1 bg-panel">
            {pane}
          </section>
        )}
      </div>
      {folderDialog}
    </Shell>
  );
}
