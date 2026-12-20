import { createStore, useSelector } from '@tanstack/react-store';
import type { Scope } from './search';

/** UI state that must survive route changes (each route mounts its own <Vault>). */
const ui = createStore<{ scope: Scope }>({ scope: 'all' });

export const setScope = (scope: Scope) => ui.setState((s) => ({ ...s, scope }));
export const useScope = (): Scope => useSelector(ui, (s) => s.scope);
