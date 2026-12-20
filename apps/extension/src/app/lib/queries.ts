import { QueryClient, queryOptions } from '@tanstack/react-query';
import { send, type ListData, type StatusInfo } from '@/lib/messages';
import type { Settings } from '@/lib/storage';
import type { CipherView } from '@vaulty/core/vault/types';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, retry: false, refetchOnWindowFocus: false } },
});

export const statusQ = queryOptions({ queryKey: ['status'], queryFn: () => send<StatusInfo>({ t: 'status' }) });
export const settingsQ = queryOptions({ queryKey: ['settings'], queryFn: () => send<Settings>({ t: 'getSettings' }) });
export const listQ = queryOptions({ queryKey: ['list'], queryFn: () => send<ListData>({ t: 'list' }) });
export const cipherQ = (id: string) =>
  queryOptions({ queryKey: ['cipher', id], queryFn: () => send<CipherView>({ t: 'cipher', id }) });

/** Every open surface (popup, side panel, options) follows the background through storage events. */
export function startLiveSync() {
  const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'session' && ('status' in changes || 'vaultVersion' in changes)) {
      void queryClient.invalidateQueries();
    } else if (area === 'local' && 'settings' in changes) {
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
    }
  };
  chrome.storage.onChanged.addListener(onChange);
  return () => chrome.storage.onChanged.removeListener(onChange);
}
