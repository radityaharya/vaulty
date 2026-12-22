import { createStore, useSelector } from '@tanstack/react-store';
import type { Scope } from './search';

export type Sort = 'name' | 'recent';
export interface Draft { name: string; uri: string }

/** UI state that must survive route changes (each route mounts its own screen). */
const ui = createStore<{ scope: Scope; sort: Sort; draft: Draft | null; query: string; scroll: number; active: number; pick: string; current: string }>({ scope: 'all', sort: 'name', draft: null, query: '', scroll: 0, active: 0, pick: '', current: '' });

export const setScope = (scope: Scope) => ui.setState((s) => ({ ...s, scope, scroll: 0, active: 0, pick: '' }));
/** Where the user was in the list, so going back from an item returns there. */
export const getPlace = () => ({ query: ui.state.query, scroll: ui.state.scroll, active: ui.state.active, pick: ui.state.pick });
export const setPlace = (p: Partial<{ query: string; scroll: number; active: number; pick: string; current: string }>) => ui.setState((s) => ({ ...s, ...p }));
/** The highlighted item, shown beside the list in the two-panel popup. */
export const useCurrent = (): string => useSelector(ui, (s) => s.current);
export const useScope = (): Scope => useSelector(ui, (s) => s.scope);
export const setSort = (sort: Sort) => ui.setState((s) => ({ ...s, sort }));
export const useSort = (): Sort => useSelector(ui, (s) => s.sort);
/** Prefill for the next new login ("Login for this site"). */
export const setDraft = (draft: Draft | null) => ui.setState((s) => ({ ...s, draft }));
export const getDraft = () => ui.state.draft;

/** "New login" in a page's menu opens the full tab with the site's address. */
const site = new URLSearchParams(location.search).get('site');
if (site && /^https?:\/\//.test(site) && URL.canParse(site)) setDraft({ name: new URL(site).hostname.replace(/^www\./, ''), uri: site });
