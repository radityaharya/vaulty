import { createStore, useSelector } from '@tanstack/react-store';
import type { Scope } from './search';

export type Sort = 'name' | 'recent';
export interface Draft { name: string; uri: string }

/** UI state that must survive route changes (each route mounts its own screen). */
const ui = createStore<{ scope: Scope; sort: Sort; draft: Draft | null; query: string; scroll: number; active: number }>({ scope: 'all', sort: 'name', draft: null, query: '', scroll: 0, active: 0 });

export const setScope = (scope: Scope) => ui.setState((s) => ({ ...s, scope, scroll: 0, active: 0 }));
/** Where the user was in the list, so going back from an item returns there. */
export const getPlace = () => ({ query: ui.state.query, scroll: ui.state.scroll, active: ui.state.active });
export const setPlace = (p: Partial<{ query: string; scroll: number; active: number }>) => ui.setState((s) => ({ ...s, ...p }));
export const useScope = (): Scope => useSelector(ui, (s) => s.scope);
export const setSort = (sort: Sort) => ui.setState((s) => ({ ...s, sort }));
export const useSort = (): Sort => useSelector(ui, (s) => s.sort);
/** Prefill for the next new login ("Login for this site"). */
export const setDraft = (draft: Draft | null) => ui.setState((s) => ({ ...s, draft }));
export const getDraft = () => ui.state.draft;
