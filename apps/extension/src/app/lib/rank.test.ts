import { expect, test } from 'bun:test';
import type { ListItem } from '@/lib/messages';
import { makeRank, sections } from './rank';

const item = (id: string, name: string, host = '', username = ''): ListItem => ({
  id, name, username, hosts: host ? [host] : [], type: 1, hint: '', folderId: null, organizationId: null, collectionIds: [],
  favorite: false, deleted: false, hasTotp: false, revised: '', reprompt: false, failed: false,
});
const items = [item('a', 'My GitHub backup'), item('b', 'GitHub Enterprise'), item('c', 'GitHub'), item('d', 'Work', 'github.com'), item('e', 'Netflix', 'netflix.com', 'me@mail.com')];
const ids = (l: ListItem[]) => l.map((i) => i.id).join('');
const none = new Set<string>();

test('exact, then prefix, then word, then host', () => expect(ids(makeRank(items)('github', {}, none))).toBe('cbad'));
test('recent use settles ties but does not beat a better match', () => {
  const now = Date.now();
  expect(ids(makeRank(items)('github', { b: now, a: now }, none, now))).toBe('cbad');
  const two = [item('x', 'Bank A'), item('y', 'Bank B')];
  expect(ids(makeRank(two)('bank', { y: now }, none, now))).toBe('yx');
});
test('every word has to match', () => expect(ids(makeRank(items)('netflix mail', {}, none)).startsWith('e')).toBe(true));
test('typos still find something', () => expect(ids(makeRank(items)('netflx', {}, none))).toBe('e'));
test('site matches are not repeated under Recent', () => {
  const s = sections(items, { c: 2, e: 1 }, [items[2]!]);
  expect(s.map((x) => [x.id, x.items.length])).toEqual([['site', 1], ['recent', 1], ['all', 5]]);
});
