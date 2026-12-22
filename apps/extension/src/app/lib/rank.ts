import Fuse from 'fuse.js';
import type { ListItem, Usage } from '@/lib/messages';

const RECENT = 5;
const DAY = 86_400_000;

/** How well one word matches an item. 0 means not at all. */
function wordScore(i: ListItem, w: string): number {
  const name = i.name.toLowerCase(), user = i.username.toLowerCase();
  if (name === w) return 100;
  if (name.startsWith(w)) return 80;
  if (name.split(/[\s._\-/]+/).some((p) => p.startsWith(w))) return 65;
  if (i.hosts.some((h) => h.startsWith(w) || h.includes(`.${w}`))) return 60;
  if (user.startsWith(w)) return 50;
  if (name.includes(w)) return 40;
  if (i.hosts.some((h) => h.includes(w))) return 35;
  return user.includes(w) ? 30 : 0;
}

/** Recent use only settles close calls, so it stays smaller than the gap between kinds of match. */
const useBoost = (at: number | undefined, now: number) => (at ? Math.max(1, 9 - (now - at) / DAY) : 0);

export const byName = (a: ListItem, b: ListItem) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

/** Search over live items: exact, prefix, host, then fuzzy. Every word has to match, except in the fuzzy tail. */
export function makeRank(items: ListItem[]) {
  let fuse: Fuse<ListItem> | undefined;
  return (query: string, usage: Usage, siteIds: ReadonlySet<string>, now = Date.now()): ListItem[] => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const words = q.split(/\s+/);
    const hits: { i: ListItem; s: number }[] = [];
    for (const i of items) {
      const whole = i.name.toLowerCase() === q ? 100 : i.name.toLowerCase().startsWith(q) ? 80 : 0;
      const each = words.map((w) => wordScore(i, w));
      if (!whole && each.includes(0)) continue;
      hits.push({ i, s: Math.max(whole, Math.min(...each)) + useBoost(usage[i.id], now) + (siteIds.has(i.id) ? 10 : 0) });
    }
    hits.sort((a, b) => b.s - a.s || byName(a.i, b.i));
    const found = new Set(hits.map((h) => h.i.id));
    fuse ??= new Fuse(items, { keys: [{ name: 'name', weight: 3 }, { name: 'hosts', weight: 2 }, { name: 'username', weight: 1 }], threshold: 0.3, ignoreLocation: true });
    return [...hits.map((h) => h.i), ...fuse.search(q).map((r) => r.item).filter((i) => !found.has(i.id))];
  };
}

export interface Section { id: 'site' | 'recent' | 'all'; items: ListItem[] }

/** What the launcher shows before anything is typed. Site matches and recent items are not repeated below each other. */
export function sections(items: ListItem[], usage: Usage, site: ListItem[]): Section[] {
  const onSite = new Set(site.map((i) => i.id));
  const used = (i: ListItem) => usage[i.id] ?? 0;
  const recent = items.filter((i) => used(i) && !onSite.has(i.id)).sort((a, b) => used(b) - used(a)).slice(0, RECENT);
  const out: Section[] = [
    { id: 'site', items: [...site].sort((a, b) => used(b) - used(a)) },
    { id: 'recent', items: recent },
    { id: 'all', items: [...items].sort(byName) },
  ];
  return out.filter((s) => s.items.length > 0);
}
