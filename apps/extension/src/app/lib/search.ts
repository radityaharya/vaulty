import Fuse from 'fuse.js';
import type { ListItem } from '@/lib/messages';

/** 'all' | 'favorites' | 'trash' | 'nofolder' | `type:<n>` | `folder:<id>` */
export type Scope = string;

export const TYPE_SCOPES: { id: Scope; label: string; type: number }[] = [
  { id: 'type:1', label: 'Logins', type: 1 },
  { id: 'type:2', label: 'Secure notes', type: 2 },
  { id: 'type:3', label: 'Cards', type: 3 },
  { id: 'type:4', label: 'Identities', type: 4 },
  { id: 'type:5', label: 'SSH keys', type: 5 },
];

export function applyScope(items: ListItem[], scope: Scope): ListItem[] {
  if (scope === 'trash') return items.filter((i) => i.deleted);
  const live = items.filter((i) => !i.deleted);
  if (scope === 'all') return live;
  if (scope === 'favorites') return live.filter((i) => i.favorite);
  if (scope === 'nofolder') return live.filter((i) => i.folderId === null);
  if (scope.startsWith('type:')) return live.filter((i) => i.type === Number(scope.slice(5)));
  if (scope.startsWith('folder:')) return live.filter((i) => i.folderId === scope.slice(7));
  return live;
}

/** Live counts for every scope, in one pass. Scopes without items are left out. */
export function scopeCounts(items: ListItem[]): Map<Scope, number> {
  const n = new Map<Scope, number>();
  const add = (s: Scope) => n.set(s, (n.get(s) ?? 0) + 1);
  for (const i of items) {
    if (i.deleted) { add('trash'); continue; }
    add('all'); add(`type:${i.type}`); add(i.folderId ? `folder:${i.folderId}` : 'nofolder');
    if (i.favorite) add('favorites');
  }
  return n;
}

export function scopeLabel(scope: Scope, folders: { id: string; name: string }[]): string {
  if (scope === 'all') return 'All items';
  if (scope === 'favorites') return 'Favorites';
  if (scope === 'trash') return 'Trash';
  if (scope === 'nofolder') return 'No folder';
  if (scope.startsWith('folder:')) return folders.find((f) => f.id === scope.slice(7))?.name ?? 'Folder';
  return TYPE_SCOPES.find((t) => t.id === scope)?.label ?? 'All items';
}

export function makeSearch(items: ListItem[], sort: 'name' | 'recent' = 'name') {
  const fuse = new Fuse(items, {
    keys: [{ name: 'name', weight: 3 }, { name: 'hosts', weight: 2 }, { name: 'username', weight: 1 }],
    threshold: 0.35,
    ignoreLocation: true,
  });
  const sorted = [...items].sort(sort === 'recent'
    ? (a, b) => b.revised.localeCompare(a.revised)
    : (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return (q: string) => (q.trim() ? fuse.search(q.trim()).map((r) => r.item) : sorted);
}
