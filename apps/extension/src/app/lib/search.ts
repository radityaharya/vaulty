import Fuse from 'fuse.js';
import type { ListItem } from '@/lib/messages';

export type Filter = 'all' | 'favorites' | 'login' | 'note' | 'card' | 'identity' | 'ssh' | 'trash';

export const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'login', label: 'Logins' },
  { id: 'note', label: 'Notes' },
  { id: 'card', label: 'Cards' },
  { id: 'identity', label: 'Identities' },
  { id: 'ssh', label: 'SSH keys' },
  { id: 'trash', label: 'Trash' },
];

const TYPE: Partial<Record<Filter, number>> = { login: 1, note: 2, card: 3, identity: 4, ssh: 5 };

export function applyFilter(items: ListItem[], f: Filter, folderId: string | null): ListItem[] {
  return items.filter((i) => {
    if (f === 'trash') return i.deleted;
    if (i.deleted) return false;
    if (folderId !== null && (folderId === '' ? i.folderId !== null : i.folderId !== folderId)) return false;
    if (f === 'favorites') return i.favorite;
    const t = TYPE[f];
    return t === undefined || i.type === t;
  });
}

export function makeSearch(items: ListItem[]) {
  const fuse = new Fuse(items, {
    keys: [{ name: 'name', weight: 3 }, { name: 'hosts', weight: 2 }, { name: 'username', weight: 1 }],
    threshold: 0.35,
    ignoreLocation: true,
    includeScore: true,
  });
  const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return (q: string) => (q.trim() ? fuse.search(q.trim()).map((r) => r.item) : sorted);
}
