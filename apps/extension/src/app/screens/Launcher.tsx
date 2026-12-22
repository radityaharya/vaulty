import { memo, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useVirtualizer } from '@tanstack/react-virtual';
import { AppWindow, Columns2, Copy, CreditCard, Inbox, ListFilter, Lock, MoreHorizontal, PanelRight, RectangleVertical, Search, SearchX, Settings2, Shield, Star, User, WandSparkles, X } from 'lucide-react';
import { send, type ListItem } from '@/lib/messages';
import { Badge } from '@vaulty/ui/primitives/badge';
import { Button } from '@vaulty/ui/primitives/button';
import { Skeleton } from '@vaulty/ui/primitives/skeleton';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@vaulty/ui/primitives/dropdown-menu';
import { cn } from '@vaulty/ui/lib/utils';
import { cachedHealthQ, listQ, siteQ, usageQ } from '../lib/queries';
import { copyKey, MOD, useItemActions, type ActionId } from '../lib/actions';
import { typeLabel } from '../lib/format';
import { isExposed, isReused, isWeak } from '../lib/health';
import { overlayOpen } from '../lib/overlay';
import { byName, makeRank, sections } from '../lib/rank';
import { TYPE_SCOPES, applyScope, scopeCounts, scopeLabel, type Scope } from '../lib/search';
import { isPopup, openManager } from '../lib/surface';
import { useSiteIcon } from '../lib/site-icons';
import { useSettings } from '../lib/use-settings';
import { useTwoPane } from '../lib/use-two-pane';
import { getPlace, setPlace, setScope, useScope } from '../lib/ui-store';
import { useStable } from '../lib/use-stable';
import { ActionMenu } from '../components/ActionMenu';
import { Brand } from '../components/AuthShell';
import { FolderDialog } from '../components/FolderDialog';
import { ItemIcon } from '../components/ItemIcon';
import { NewItemSheet } from '../components/NewItemSheet';
import { SyncStatus } from '../components/SyncStatus';
import { useTotp } from '../components/use-totp';
import { SiteMatchCard } from '../components/vaulty/site-match-card';

const ROW = 52, HEAD = 32, HERO = 146;
type Risk = 'exposed' | 'weak' | 'reused' | null;
type Run = (id: ActionId, item: ListItem) => void;
type Entry =
  | { kind: 'head'; key: string; label: string; count?: number }
  | { kind: 'hero' | 'item'; key: string; item: ListItem; first: boolean; last: boolean };

const group = (id: string, items: ListItem[], hero = false): Entry[] => items.map((item, n) => ({
  kind: hero && n === 0 ? 'hero' : 'item', key: `${id}-${item.id}`, item, first: n === (hero ? 1 : 0), last: n === items.length - 1,
}));

const rowBtn = 'inline-flex size-7 items-center justify-center rounded-sm hover:bg-foreground/10';

/** Memoised with plain props: while scrolling, only rows that come into view are rendered. */
const Row = memo(function Row({ item, id, top, first, last, active, risk, onSite, onRun }: {
  item: ListItem; id: string; top: number; first: boolean; last: boolean; active: boolean; risk: Risk; onSite: boolean; onRun: Run;
}) {
  const [hover, setHover] = useState(false);
  const act = (what: ActionId) => (e: React.MouseEvent) => { e.stopPropagation(); onRun(what, item); };
  const live = (hover || active) && !item.deleted;
  return (
    <div id={id} role="option" aria-selected={active} tabIndex={-1} style={{ height: ROW, transform: `translateY(${top}px)` }}
      onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)} onClick={() => onRun('open', item)}
      className={cn('absolute inset-x-3 top-0 flex cursor-default items-center gap-3 border-x border-border bg-card px-2.5',
        first && 'rounded-t-xl border-t', last ? 'rounded-b-xl border-b' : 'border-b border-b-border/60',
        active ? 'z-10 rounded-lg bg-muted shadow-[inset_0_0_0_1.5px_var(--foreground)]' : hover && 'bg-[color-mix(in_srgb,var(--muted)_45%,var(--card))]')}>
      <ItemIcon type={item.type} name={item.name} hosts={item.hosts} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 text-sm font-semibold">
          <span data-testid="row-name" className="truncate">{item.name}</span>
          {item.favorite && <Star className="size-3 shrink-0 fill-current text-star" aria-label="Favorite" />}
        </div>
        <div className="truncate text-xs text-muted-foreground">{item.username || item.hint || item.hosts[0] || (item.type === 2 ? 'Secure note' : typeLabel(item.type))}</div>
      </div>
      {!live && risk && <Badge variant={risk === 'exposed' ? 'danger' : risk === 'weak' ? 'weak' : 'muted'}>{risk === 'exposed' ? 'Exposed' : risk === 'weak' ? 'Weak' : 'Reused'}</Badge>}
      {live && (
        <div className="flex shrink-0 items-center gap-0.5">
          {item.type === 1 && item.username && <button type="button" tabIndex={-1} className={rowBtn} aria-label={`Copy username of ${item.name}`} title="Copy username" onClick={act('username')}><User className="size-3.5" /></button>}
          {item.type === 1 && <button type="button" tabIndex={-1} className={rowBtn} aria-label={`Copy password of ${item.name}`} title="Copy password" onClick={act('password')}><Copy className="size-3.5" /></button>}
          {item.type === 3 && <button type="button" tabIndex={-1} className={rowBtn} aria-label={`Copy number of ${item.name}`} title="Copy card number" onClick={act('number')}><CreditCard className="size-3.5" /></button>}
          {onSite && <Button size="sm" tabIndex={-1} className="ml-1" aria-label={`Fill ${item.name}, ${item.username}`} onClick={act('fill')}>Fill</Button>}
        </div>
      )}
    </div>
  );
});

function Hero({ item, host, matches, active, onRun }: { item: ListItem; host: string; matches: number; active: boolean; onRun: Run }) {
  const icon = useSiteIcon(item.hosts);
  const { info, remaining } = useTotp(item.hasTotp && !item.reprompt ? item.id : null);
  return (
    <div className={cn('rounded-xl', active && 'shadow-[0_0_0_2px_var(--background),0_0_0_3.5px_var(--foreground)]')}>
      <SiteMatchCard host={host} matches={matches} name={item.name} username={item.username} favorite={item.favorite} icon={icon} totp={info?.code} remaining={remaining}
        onOpen={() => onRun('open', item)} onFill={() => onRun('fill', item)} onCopyPassword={() => onRun('password', item)} onCopyCode={() => onRun('code', item)} />
    </div>
  );
}

interface ListHandle { show: (index: number) => void; top: () => void }

/** Owns the virtualizer, so scrolling re-renders this list and nothing around it. */
const List = memo(function List({ entries, activeKey, risks, siteIds, host, onRun, handle }: {
  entries: Entry[]; activeKey: string | undefined; risks: Map<string, Risk>; siteIds: ReadonlySet<string>; host: string; onRun: Run; handle: React.RefObject<ListHandle | null>;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [start] = useState(() => getPlace().scroll);
  const virt = useVirtualizer({
    count: entries.length, getScrollElement: () => scroller.current, overscan: 6, initialOffset: start, paddingStart: 4, paddingEnd: 12, scrollPaddingStart: HEAD, scrollPaddingEnd: 8,
    estimateSize: (i) => (entries[i]!.kind === 'head' ? HEAD : entries[i]!.kind === 'hero' ? HERO : ROW), getItemKey: (i) => entries[i]!.key,
  });
  useImperativeHandle(handle, () => ({ show: (i) => virt.scrollToIndex(i), top: () => scroller.current?.scrollTo({ top: 0 }) }), [virt]);
  useLayoutEffect(() => { if (start) scroller.current?.scrollTo({ top: start }); }, [start]);
  // A layout effect, because its cleanup runs while the list is still in the page.
  useLayoutEffect(() => { const el = scroller.current; return () => setPlace({ scroll: el?.scrollTop ?? 0 }); }, []);
  return (
    <div ref={scroller} id="vault-list" role="listbox" aria-label="Vault items" className="min-h-0 flex-1 overflow-y-auto overscroll-contain [contain:strict]">
      <div role="presentation" className="relative" style={{ height: virt.getTotalSize() }}>
        {virt.getVirtualItems().map((v) => {
          const e = entries[v.index]!;
          if (e.kind === 'head') {
            return (
              <div key={e.key} role="presentation" style={{ height: HEAD, transform: `translateY(${v.start}px)` }} className="absolute inset-x-0 top-0 flex items-end gap-1.5 px-4 pb-1.5 text-xs font-semibold text-muted-foreground">
                {e.label}{e.count !== undefined && <span className="font-normal tabular-nums">{e.count}</span>}
              </div>
            );
          }
          if (e.kind === 'hero') {
            return (
              <div key={e.key} id={`row-${e.key}`} data-index={v.index} ref={virt.measureElement} role="option" aria-selected={e.key === activeKey} aria-label={`${e.item.name}, ${e.item.username}`}
                style={{ transform: `translateY(${v.start}px)` }} className="absolute inset-x-3 top-0 pb-2 pt-1">
                <Hero item={e.item} host={host} matches={siteIds.size} active={e.key === activeKey} onRun={onRun} />
              </div>
            );
          }
          return <Row key={e.key} id={`row-${e.key}`} item={e.item} top={v.start} first={e.first} last={e.last} active={e.key === activeKey} risk={risks.get(e.item.id) ?? null} onSite={siteIds.has(e.item.id)} onRun={onRun} />;
        })}
      </div>
    </div>
  );
});

function FilterMenu({ items, folders }: { items: ListItem[]; folders: { id: string; name: string }[] }) {
  const scope = useScope();
  const counts = useMemo(() => scopeCounts(items), [items]);
  const Option = ({ id, label }: { id: Scope; label: string }) => (
    <DropdownMenuRadioItem value={id} className="justify-between">
      <span className="truncate">{label}</span><span className="text-xs tabular-nums text-muted-foreground">{counts.get(id) ?? 0}</span>
    </DropdownMenuRadioItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Choose what to show" title="Filter" />}><ListFilter /></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuRadioGroup value={scope} onValueChange={(v) => setScope(v as Scope)}>
          <Option id="all" label="All items" />
          <Option id="favorites" label="Favorites" />
          <DropdownMenuSeparator />
          {TYPE_SCOPES.filter((t) => counts.has(t.id)).map((t) => <Option key={t.id} id={t.id} label={t.label} />)}
          {folders.length > 0 && (
            <DropdownMenuGroup><DropdownMenuSeparator /><DropdownMenuLabel>Folders</DropdownMenuLabel>
              {folders.map((f) => <Option key={f.id} id={`folder:${f.id}`} label={f.name} />)}
            </DropdownMenuGroup>
          )}
          <DropdownMenuSeparator />
          <Option id="trash" label="Trash" />
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AppMenu() {
  const nav = useNavigate();
  const two = useTwoPane();
  const { patch } = useSettings();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Menu" />}><MoreHorizontal /></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onClick={() => void nav({ to: '/generate' })}><WandSparkles />Generator</DropdownMenuItem>
        <DropdownMenuItem onClick={() => openManager()}><AppWindow />Manage vault</DropdownMenuItem>
        <DropdownMenuItem onClick={() => openManager('/health')}><Shield />Password health</DropdownMenuItem>
        {isPopup && <DropdownMenuItem onClick={() => void patch({ twoPane: !two })}>{two ? <RectangleVertical /> : <Columns2 />}{two ? 'One panel' : 'Two panels'}</DropdownMenuItem>}
        {isPopup && <DropdownMenuItem onClick={async () => { const w = await chrome.windows.getCurrent(); await chrome.sidePanel.open({ windowId: w.id! }); window.close(); }}><PanelRight />Open in side panel</DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void nav({ to: '/settings' })}><Settings2 />Settings</DropdownMenuItem>
        <DropdownMenuItem onClick={() => void send({ t: 'lock' })}><Lock />Lock vault</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const kbd = 'rounded-xs border border-border bg-secondary px-1.5 font-mono text-2xs font-medium text-muted-foreground';

/** Popup and side panel: search, fill, copy. */
export function Launcher() {
  const { data, isError, error } = useQuery(listQ);
  const site = useQuery(siteQ);
  const usage = useQuery({ ...usageQ, staleTime: 0, refetchOnMount: () => getPlace().scroll === 0 });
  const health = useQuery(cachedHealthQ);
  const scope = useScope();
  const [query, setQuery] = useState(() => getPlace().query);
  const [picked, setPicked] = useState(() => getPlace().pick);
  const [actions, setActions] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [folder, setFolder] = useState<{ id: string | null; name: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<ListHandle>(null);
  const run = useItemActions();
  const nav = useNavigate();
  const two = useTwoPane();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const routeId = two ? /^\/item\/(.+)$/.exec(path)?.[1] : undefined;

  const items = data?.items;
  const live = useMemo(() => applyScope(items ?? [], scope === 'trash' ? 'trash' : 'all'), [items, scope]);
  const rank = useMemo(() => makeRank(live), [live]);
  const matches = useMemo(() => (site.data?.ids ?? []).flatMap((x) => live.find((i) => i.id === x) ?? []), [site.data, live]);
  const siteIds = useMemo(() => new Set(matches.map((m) => m.id)), [matches]);
  const risks = useMemo(() => new Map((health.data?.items ?? []).map((i): [string, Risk] => [i.id, isExposed(i) ? 'exposed' : isWeak(i) ? 'weak' : isReused(i) ? 'reused' : null])), [health.data]);

  const entries = useMemo((): Entry[] => {
    const used = usage.data ?? {};
    if (query.trim()) {
      const hits = rank(query, used, siteIds);
      if (scope === 'all' || scope === 'trash') return group('hit', hits);
      const inside = new Set(applyScope(live, scope).map((i) => i.id));
      const rest = hits.filter((i) => !inside.has(i.id));
      return [...group('hit', hits.filter((i) => inside.has(i.id))), ...(rest.length ? [{ kind: 'head' as const, key: 'h-rest', label: 'Everywhere else' }] : []), ...group('rest', rest)];
    }
    if (scope !== 'all') return group('scope', applyScope(live, scope).sort(byName));
    return sections(live, used, matches).flatMap((s): Entry[] => s.id === 'site'
      ? group('site', s.items, true)
      : [{ kind: 'head', key: `h-${s.id}`, label: s.id === 'recent' ? 'Recent' : 'All items', count: s.id === 'all' ? s.items.length : undefined }, ...group(s.id, s.items)]);
  }, [query, usage.data, rank, siteIds, scope, live, matches]);

  const picks = useMemo(() => entries.flatMap((e, i) => (e.kind === 'head' ? [] : [i])), [entries]);
  const at = Math.max(0, picks.findIndex((i) => entries[i]!.key === picked));
  const current = entries[picks[at] ?? -1];
  const target = current && current.kind !== 'head' ? current : undefined;
  const onSite = !!target && siteIds.has(target.item.id);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setPicked(''); list.current?.top();
    if (routeId) void nav({ to: '/' });
  }, [query, scope]);
  useEffect(() => setPlace({ current: target?.item.id ?? '' }), [target?.item.id]);
  // An item opened from elsewhere, such as one just saved, becomes the highlighted one.
  const synced = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!routeId) { synced.current = undefined; return; }
    const i = synced.current === routeId ? -1 : entries.findIndex((e) => e.kind !== 'head' && e.item.id === routeId);
    if (i < 0) return;
    synced.current = routeId;
    setPicked(entries[i]!.key); list.current?.show(i);
  }, [routeId, entries]);
  useEffect(() => setPlace({ query, pick: picked }), [query, picked]);

  const onRun = useStable((id: ActionId, item: ListItem) => {
    if (id === 'open') { const e = entries.find((x) => x.kind !== 'head' && x.item.id === item.id && (x.key === target?.key || target?.item.id !== item.id)); if (e) { setPlace({ pick: e.key }); if (two) setPicked(e.key); } if (two) { if (path !== '/') void nav({ to: '/' }); return; } }
    run(id, item);
  });
  function move(by: number) {
    const n = Math.max(0, Math.min(at + by, picks.length - 1));
    const i = picks[n];
    if (i === undefined) return;
    setPicked(entries[i]!.key);
    if (two && path !== '/') void nav({ to: '/' });
    if (n === 0) list.current?.top(); else list.current?.show(i);
  }

  function openByKey(item: ListItem) {
    onRun('open', item);
    if (two) document.querySelector<HTMLElement>('[data-detail]')?.focus();
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing || overlayOpen()) return;
    const el = input.current;
    const inSearch = e.target === el;
    const caretAtEnd = inSearch && el!.selectionStart === query.length && el!.selectionEnd === query.length;
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter' && inSearch && target) { e.preventDefault(); if (onSite && !e.shiftKey) onRun('fill', target.item); else openByKey(target.item); }
    else if (e.key === 'ArrowRight' && caretAtEnd && target) { e.preventDefault(); openByKey(target.item); }
    else if (e.key === 'Backspace' && inSearch && !query && scope !== 'all') { e.preventDefault(); setScope('all'); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && target) { e.preventDefault(); setActions(true); }
    else if (e.key === 'Escape' && (query || scope !== 'all')) { e.preventDefault(); if (query) setQuery(''); else setScope('all'); }
    else if (target && !getSelection()?.toString() && (!inSearch || el!.selectionStart === el!.selectionEnd)) {
      const what = copyKey(e, target.item);
      if (what) { e.preventDefault(); onRun(what, target.item); }
    }
  }

  return (
    <section aria-label="Items" onKeyDown={onKey} className="mx-auto flex h-full w-full max-w-[560px] flex-col">
      <header className="flex shrink-0 items-center gap-1.5 px-3 pb-2 pt-3">
        <div className="field-focus flex h-11 min-w-0 flex-1 items-center gap-2 rounded-lg border border-input bg-card pl-3 pr-1.5">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          {scope !== 'all' && (
            <button type="button" aria-label={`Remove filter ${scopeLabel(scope, data?.folders ?? [])}`} onClick={() => { setScope('all'); input.current?.focus(); }}
              className="flex h-7 max-w-28 shrink-0 items-center gap-1 rounded-sm bg-primary pl-2 pr-1.5 text-xs font-semibold text-primary-foreground">
              <span className="truncate">{scopeLabel(scope, data?.folders ?? [])}</span><X className="size-3 shrink-0" />
            </button>
          )}
          <input ref={input} autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your vault" spellCheck={false} autoComplete="off"
            aria-label="Search vault" role="combobox" aria-expanded aria-controls="vault-list" aria-activedescendant={target ? `row-${target.key}` : undefined}
            className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground" />
          <FilterMenu items={items ?? []} folders={data?.folders ?? []} />
        </div>
        <NewItemSheet compact open={newOpen} onOpenChange={setNewOpen} onNewFolder={() => setFolder({ id: null, name: '' })} />
        <AppMenu />
      </header>

      {!data && !isError && (
        <div className="flex-1 space-y-4 px-5 pt-3">
          {Array.from({ length: 8 }, (_, i) => <div key={i} className="flex items-center gap-3"><Skeleton className="size-9 rounded-md" /><div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-2/5" /><Skeleton className="h-2.5 w-3/5" /></div></div>)}
        </div>
      )}
      {isError && <p role="alert" className="flex-1 p-4 text-destructive-text">{error.message}</p>}
      {data && entries.length > 0 && <List entries={entries} activeKey={target?.key} risks={risks} siteIds={siteIds} host={site.data?.host ?? ''} onRun={onRun} handle={list} />}
      {data && entries.length === 0 && (
        <div id="vault-list" className="flex flex-1 flex-col items-center justify-center gap-2 px-8 text-center">
          {query ? <SearchX className="size-5 text-muted-foreground" /> : <Inbox className="size-5 text-muted-foreground" />}
          <p className="text-base font-semibold">{query ? 'No matches' : scope === 'trash' ? 'Trash is empty' : 'Nothing here yet'}</p>
          <p className="text-sm text-muted-foreground">{query ? `Nothing in your vault matches "${query}".` : 'Items you save will show up here.'}</p>
          {query && scope !== 'trash' && <Button variant="outline" size="sm" className="mt-1" onClick={() => setNewOpen(true)}>New item</Button>}
        </div>
      )}

      <footer className="flex h-11 shrink-0 items-center gap-1.5 border-t border-border bg-panel pl-3 pr-2">
        <Brand size={22} className="shrink-0 rounded-xs" />
        <SyncStatus short={two} />
        <span className="flex-1" />
        {target && (
          <>
            <Button variant="ghost" size="sm" tabIndex={-1} onClick={() => onRun(onSite ? 'fill' : 'open', target.item)}>{onSite ? 'Fill' : 'Open'}<kbd className={kbd}>↵</kbd></Button>
            <ActionMenu item={target.item} onSite={onSite} open={actions} onOpenChange={(o) => { setActions(o); if (!o) setTimeout(() => input.current?.focus()); }} onRun={onRun}
              trigger={<Button variant="ghost" size="sm" />}>Actions<kbd className={kbd}>{MOD} K</kbd></ActionMenu>
          </>
        )}
      </footer>
      <FolderDialog state={folder} onClose={() => setFolder(null)} onDeleted={() => setScope('all')} />
    </section>
  );
}
