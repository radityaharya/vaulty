import { memo, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useHotkey } from '@tanstack/react-hotkeys';
import { ArrowUpDown, Check, FolderInput, Inbox, MoreHorizontal, MousePointerClick, Pencil, RotateCcw, Search, SearchX, Star, Trash2, X } from 'lucide-react';
import { send, type ListItem } from '@/lib/messages';
import { Badge } from '@vaulty/ui/primitives/badge';
import { Button } from '@vaulty/ui/primitives/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@vaulty/ui/primitives/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@vaulty/ui/primitives/dropdown-menu';
import { cn } from '@vaulty/ui/lib/utils';
import { cachedHealthQ, listQ } from '../lib/queries';
import { copyKey, useItemActions } from '../lib/actions';
import { typeLabel } from '../lib/format';
import { isExposed, isReused, isWeak } from '../lib/health';
import { overlayOpen } from '../lib/overlay';
import { byName, makeRank } from '../lib/rank';
import { applyScope, scopeLabel } from '../lib/search';
import { getPlace, setPlace, setScope, setSort, useScope, useSort, type Sort } from '../lib/ui-store';
import { useStable } from '../lib/use-stable';
import { useWide } from '../lib/use-wide';
import { DELETE_MARK, FolderDialog } from '../components/FolderDialog';
import { ItemIcon } from '../components/ItemIcon';
import { NewItemSheet } from '../components/NewItemSheet';
import { Shell } from '../components/Shell';
import { SyncStatus } from '../components/SyncStatus';
import { toast, toastUndo } from '../components/toast';
import { DetailPane } from './Detail';
import { Editor } from './Editor';

const ROW = 56;
type Risk = 'exposed' | 'weak' | 'reused' | null;

const Row = memo(function Row({ item, top, first, last, active, checked, selecting, risk, onOpen, onCheck }: {
  item: ListItem; top: number; first: boolean; last: boolean; active: boolean; checked: boolean; selecting: boolean; risk: Risk;
  onOpen: (id: string) => void; onCheck: (id: string, range: boolean) => void;
}) {
  return (
    <div id={`row-${item.id}`} role="option" aria-selected={active} tabIndex={-1} style={{ height: ROW, transform: `translateY(${top}px)` }}
      onClick={(e) => (e.ctrlKey || e.metaKey || e.shiftKey ? onCheck(item.id, e.shiftKey) : onOpen(item.id))}
      className={cn('group absolute inset-x-3 top-0 flex cursor-default select-none items-center gap-3 border-x border-border bg-card px-3',
        first && 'rounded-t-xl border-t', last ? 'rounded-b-xl border-b' : 'border-b border-b-border/60',
        active ? 'z-10 rounded-lg bg-muted shadow-[inset_0_0_0_1.5px_var(--foreground)]' : checked ? 'bg-muted' : 'hover:bg-[color-mix(in_srgb,var(--muted)_45%,var(--card))]')}>
      <span className="relative size-9 shrink-0">
        <ItemIcon type={item.type} name={item.name} hosts={item.hosts} className={cn(selecting ? 'invisible' : 'group-hover:invisible')} />
        <button type="button" role="checkbox" aria-checked={checked} aria-label={`Select ${item.name}`} tabIndex={-1} onClick={(e) => { e.stopPropagation(); onCheck(item.id, e.shiftKey); }}
          className={cn('absolute inset-0 place-items-center', selecting ? 'grid' : 'hidden group-hover:grid')}>
          <span className={cn('grid size-5 place-items-center rounded-xs border', checked ? 'border-primary bg-primary text-brand-on-primary' : 'border-input bg-card')}>{checked && <Check className="size-3.5" strokeWidth={2.5} />}</span>
        </button>
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 text-base font-semibold">
          <span data-testid="row-name" className="truncate">{item.name}</span>
          {item.favorite && <Star className="size-3 shrink-0 fill-current text-star" aria-label="Favorite" />}
        </div>
        <div className="truncate text-xs text-muted-foreground">{item.username || item.hint || item.hosts[0] || (item.type === 2 ? 'Secure note' : typeLabel(item.type))}</div>
      </div>
      {risk && <Badge variant={risk === 'exposed' ? 'danger' : risk === 'weak' ? 'weak' : 'muted'}>{risk === 'exposed' ? 'Exposed' : risk === 'weak' ? 'Weak' : 'Reused'}</Badge>}
    </div>
  );
});

interface ListHandle { show: (index: number) => void; top: () => void }

const List = memo(function List({ rows, activeId, checked, risks, onOpen, onCheck, handle }: {
  rows: ListItem[]; activeId: string | undefined; checked: ReadonlySet<string>; risks: Map<string, Risk>;
  onOpen: (id: string) => void; onCheck: (id: string, range: boolean) => void; handle: React.RefObject<ListHandle | null>;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [start] = useState(() => getPlace().scroll);
  const virt = useVirtualizer({ count: rows.length, getScrollElement: () => scroller.current, estimateSize: () => ROW, overscan: 6, paddingStart: 4, paddingEnd: 16, scrollPaddingEnd: 8, initialOffset: start, getItemKey: (i) => rows[i]!.id });
  useImperativeHandle(handle, () => ({ show: (i) => virt.scrollToIndex(i), top: () => scroller.current?.scrollTo({ top: 0 }) }), [virt]);
  return (
    <div ref={scroller} id="vault-list" role="listbox" aria-label="Vault items" onScroll={(e) => setPlace({ scroll: e.currentTarget.scrollTop })} className="min-h-0 flex-1 overflow-y-auto overscroll-contain [contain:strict]">
      <div role="presentation" className="relative" style={{ height: virt.getTotalSize() }}>
        {virt.getVirtualItems().map((v) => {
          const it = rows[v.index]!;
          return <Row key={it.id} item={it} top={v.start} first={v.index === 0} last={v.index === rows.length - 1} active={it.id === activeId} checked={checked.has(it.id)} selecting={checked.size > 0} risk={risks.get(it.id) ?? null} onOpen={onOpen} onCheck={onCheck} />;
        })}
      </div>
    </div>
  );
});

/** What can be done with everything that is ticked. */
function BulkBar({ ids, all, trash, folders, onAll, onClear }: { ids: string[]; all: boolean; trash: boolean; folders: { id: string; name: string }[]; onAll: () => void; onClear: () => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const n = `${ids.length} item${ids.length === 1 ? '' : 's'}`;
  async function run(op: 'move' | 'trash' | 'restore' | 'delete', folderId: string | null, done: string) {
    setBusy(true);
    try {
      await send({ t: 'bulk', op, ids, folderId });
      await qc.invalidateQueries();
      onClear();
      if (op === 'trash') toastUndo(done, async () => { await send({ t: 'bulk', op: 'restore', ids, folderId: null }); await qc.invalidateQueries(); });
      else toast(done);
    } catch (e) { toast(e instanceof Error ? e.message : 'Something went wrong'); }
    finally { setBusy(false); setConfirm(false); }
  }
  return (
    <div role="toolbar" aria-label="Selected items" className="mx-3 mb-2 flex h-11 shrink-0 items-center gap-1 rounded-lg bg-primary pl-3 pr-1.5 text-primary-foreground [&_button:hover]:bg-primary-foreground/15">
      <span className="flex-1 truncate text-sm font-semibold">{ids.length} selected</span>
      {!all && <Button variant="ghost" size="sm" onClick={onAll}>All</Button>}
      {trash ? (
        <>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run('restore', null, `${n} restored`)}><RotateCcw />Restore</Button>
          <Button variant="ghost" size="icon" aria-label="Delete permanently" title="Delete permanently" disabled={busy} onClick={() => setConfirm(true)}><Trash2 /></Button>
        </>
      ) : (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="sm" disabled={busy} />}><FolderInput />Move</DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {folders.map((f) => <DropdownMenuItem key={f.id} onClick={() => void run('move', f.id, `${n} moved to ${f.name}`)}><span className="truncate">{f.name}</span></DropdownMenuItem>)}
              <DropdownMenuItem onClick={() => void run('move', null, `${n} taken out of folders`)}>No folder</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="ghost" size="icon" aria-label="Move to trash" title="Move to trash" disabled={busy} onClick={() => void run('trash', null, `${n} moved to trash`)}><Trash2 /></Button>
        </>
      )}
      <Button variant="ghost" size="icon" aria-label="Clear selection" onClick={onClear}><X /></Button>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Delete {n} permanently?</DialogTitle><DialogDescription>They will be removed for good. This can’t be undone.</DialogDescription></DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
            <Button variant="destructive" disabled={busy} onClick={() => void run('delete', null, `${n} deleted`)}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The full tab: browse, edit and tidy up the whole vault. */
export function Manager({ id, mode = 'view', newType }: { id?: string; mode?: 'view' | 'edit' | 'new'; newType?: number }) {
  const nav = useNavigate();
  const wide = useWide();
  const { data, isError, error } = useQuery(listQ);
  const health = useQuery(cachedHealthQ);
  const scope = useScope();
  const sort = useSort();
  const [query, setQuery] = useState(() => getPlace().query);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [folder, setFolder] = useState<{ id: string | null; name: string } | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<ListHandle>(null);
  const anchor = useRef<string | null>(null);
  const act = useItemActions();

  const folders = data?.folders ?? [];
  const scoped = useMemo(() => applyScope(data?.items ?? [], scope), [data, scope]);
  const rank = useMemo(() => makeRank(scoped), [scoped]);
  const rows = useMemo(() => (query.trim() ? rank(query, {}, new Set()) : [...scoped].sort(sort === 'recent' ? (a, b) => b.revised.localeCompare(a.revised) : byName)), [query, rank, scoped, sort]);
  const risks = useMemo(() => new Map((health.data?.items ?? []).map((i): [string, Risk] => [i.id, isExposed(i) ? 'exposed' : isWeak(i) ? 'weak' : isReused(i) ? 'reused' : null])), [health.data]);
  const active = rows.findIndex((r) => r.id === id);
  const picked = useMemo(() => rows.filter((r) => checked.has(r.id)).map((r) => r.id), [rows, checked]);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setPlace({ query }); setChecked(new Set()); list.current?.top();
  }, [query, scope, sort]);
  const lastScope = useRef(scope);
  useEffect(() => { if (lastScope.current !== scope) { lastScope.current = scope; setQuery(''); } }, [scope]);
  useHotkey('/', (e) => { e.preventDefault(); input.current?.focus(); });

  const open = useStable((itemId: string) => void nav({ to: '/item/$id', params: { id: itemId }, replace: !!id }));
  const check = useStable((itemId: string, range: boolean) => {
    const next = new Set(checked);
    const from = rows.findIndex((r) => r.id === anchor.current), to = rows.findIndex((r) => r.id === itemId);
    if (range && from >= 0) for (let i = Math.min(from, to); i <= Math.max(from, to); i++) next.add(rows[i]!.id);
    else if (!next.delete(itemId)) next.add(itemId);
    anchor.current = itemId;
    setChecked(next);
  });

  function onKey(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing || overlayOpen()) return;
    const inSearch = e.target === input.current;
    const current = rows[active];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = Math.max(0, Math.min(active + (e.key === 'ArrowDown' ? 1 : -1), rows.length - 1));
      if (rows[n]) { list.current?.show(n); open(rows[n].id); }
    } else if (e.key === 'Enter' && inSearch && rows[0] && active < 0) { e.preventDefault(); open(rows[0].id); }
    else if (e.key === 'Escape' && checked.size) { e.preventDefault(); setChecked(new Set()); }
    else if (e.key === 'Escape' && query) { e.preventDefault(); setQuery(''); }
    else if (current && !getSelection()?.toString() && (!inSearch || input.current!.selectionStart === input.current!.selectionEnd)) {
      const what = copyKey(e, current);
      if (what) { e.preventDefault(); act(what, current); }
    }
  }

  const pane = mode === 'new' ? <Editor type={newType} />
    : mode === 'edit' && id ? <Editor key={id} id={id} />
    : id ? <DetailPane key={id} id={id} onBack={wide ? undefined : () => void nav({ to: '/' })} />
    : (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-8 text-center">
        <MousePointerClick className="size-5 text-muted-foreground" />
        <p className="text-base font-semibold">Pick an item to see it here</p>
        <p className="max-w-72 text-sm text-muted-foreground">Hold Shift or Ctrl while clicking to select several and move or delete them together.</p>
      </div>
    );
  const showPane = wide || !!id || mode !== 'view';

  return (
    <Shell>
      <div className="flex min-h-0 flex-1">
        {(wide || !showPane) && (
          <section aria-label="Items" onKeyDown={onKey} className={cn('flex min-h-0 flex-col', wide ? 'w-[clamp(300px,34vw,420px)] shrink-0 border-r border-border' : 'flex-1')}>
            <header className="flex h-14 shrink-0 items-center gap-1.5 px-4">
              <h1 className="truncate font-display text-xl font-bold">{scopeLabel(scope, folders)}</h1>
              <span className="font-mono text-xs text-muted-foreground">{scoped.length}</span>
              {scope.startsWith('folder:') && (
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Folder actions" />}><MoreHorizontal /></DropdownMenuTrigger>
                  <DropdownMenuContent className="w-48">
                    <DropdownMenuItem onClick={() => setFolder({ id: scope.slice(7), name: scopeLabel(scope, folders) })}><Pencil />Rename folder</DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onClick={() => setFolder({ id: scope.slice(7), name: DELETE_MARK })}><Trash2 />Delete folder</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <span className="flex-1" />
              <NewItemSheet open={newOpen} onOpenChange={setNewOpen} onNewFolder={() => setFolder({ id: null, name: '' })} />
            </header>
            <div className="flex shrink-0 items-center gap-1.5 px-3 pb-2">
              <div className="field-focus flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-input bg-card pl-3 pr-2">
                <Search className="size-4 shrink-0 text-muted-foreground" />
                <input ref={input} autoFocus={mode === 'view'} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${scopeLabel(scope, folders).toLowerCase()}`} spellCheck={false} autoComplete="off"
                  aria-label="Search vault" role="combobox" aria-expanded aria-controls="vault-list" aria-activedescendant={active >= 0 ? `row-${id}` : undefined} className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground" />
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Sort" title="Sort" />}><ArrowUpDown /></DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuRadioGroup value={sort} onValueChange={(v) => setSort(v as Sort)}>
                    <DropdownMenuRadioItem value="name">Name</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="recent">Recently updated</DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {picked.length > 0 && <BulkBar ids={picked} all={picked.length === rows.length} trash={scope === 'trash'} folders={folders} onAll={() => setChecked(new Set(rows.map((r) => r.id)))} onClear={() => setChecked(new Set())} />}
            {isError && <p role="alert" className="p-4 text-destructive-text">{error.message}</p>}
            {rows.length > 0 ? <List rows={rows} activeId={id} checked={checked} risks={risks} onOpen={open} onCheck={check} handle={list} /> : (
              <div id="vault-list" className="flex flex-1 flex-col items-center justify-center gap-2 px-8 text-center">
                {data && (query ? <SearchX className="size-5 text-muted-foreground" /> : <Inbox className="size-5 text-muted-foreground" />)}
                {data && <p className="text-base font-semibold">{query ? 'No matches' : scope === 'trash' ? 'Trash is empty' : 'Nothing here yet'}</p>}
              </div>
            )}
            <footer className="flex h-10 shrink-0 items-center border-t border-border px-2.5"><SyncStatus /></footer>
          </section>
        )}
        {showPane && (
          <section aria-label="Item details" className="min-h-0 min-w-0 flex-1 bg-panel"><div className="mx-auto h-full max-w-[680px]">{pane}</div></section>
        )}
      </div>
      <FolderDialog state={folder} onClose={() => setFolder(null)} onDeleted={() => setScope('all')} />
    </Shell>
  );
}
