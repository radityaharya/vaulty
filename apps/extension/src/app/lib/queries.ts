import { QueryClient, queryOptions } from '@tanstack/react-query';
import { send, type HealthData, type ListData, type SiteMatches, type StatusInfo, type Usage } from '@/lib/messages';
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

/** Logins matching the active tab. Refetched each time a surface mounts and on tab changes. */
export const siteQ = queryOptions({ queryKey: ['site'], queryFn: () => send<SiteMatches>({ t: 'siteMatches' }), staleTime: 0 });
export const usageQ = queryOptions({ queryKey: ['usage'], queryFn: () => send<Usage>({ t: 'usage' }) });
export const iconsQ = queryOptions({ queryKey: ['icons'], queryFn: () => send<Record<string, string>>({ t: 'icons' }) });
/** The last health result, if any. Running the check takes seconds on a big vault, so only the Health screen does. */
export const cachedHealthQ = queryOptions({ queryKey: ['health', 'cached'], queryFn: () => send<HealthData | null>({ t: 'health', exposed: false, cached: true }) });
export const healthQ = (exposed: boolean) =>
  queryOptions({ queryKey: ['health', exposed], queryFn: () => send<HealthData>({ t: 'health', exposed, cached: false }) });

/** Every open surface (popup, side panel, options) follows the background through storage events. */
export function startLiveSync() {
  const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'session' && changes.status && changes.status.newValue !== 'unlocked') {
      // Decrypted items must not stay in this page's memory after a lock.
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'status' && q.queryKey[0] !== 'settings' });
      queryClient.getMutationCache().clear();
      void queryClient.invalidateQueries({ queryKey: ['status'] });
    } else if (area === 'session' && ('syncError' in changes || 'syncedAt' in changes) && !('vaultVersion' in changes)) {
      void queryClient.invalidateQueries({ queryKey: ['status'] });
    } else if (area === 'session' && ('status' in changes || 'vaultVersion' in changes)) {
      void queryClient.invalidateQueries();
    } else if (area === 'session' && 'iconsAt' in changes) {
      void queryClient.invalidateQueries({ queryKey: ['icons'] });
    } else if (area === 'local' && 'settings' in changes) {
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
      void queryClient.invalidateQueries({ queryKey: ['icons'] });
    }
  };
  const onTab = () => void queryClient.invalidateQueries({ queryKey: ['site'] });
  let touched = 0;
  const onActivity = () => {
    if (Date.now() - touched < 15_000) return;
    touched = Date.now();
    void send({ t: 'touch' }).catch(() => {});
  };
  onActivity();
  const ACTIVITY = ['pointerdown', 'keydown', 'wheel'] as const;
  for (const e of ACTIVITY) window.addEventListener(e, onActivity, { capture: true, passive: true });
  chrome.storage.onChanged.addListener(onChange);
  chrome.tabs.onActivated.addListener(onTab);
  chrome.tabs.onUpdated.addListener(onTab);
  return () => {
    for (const e of ACTIVITY) window.removeEventListener(e, onActivity, { capture: true });
    chrome.storage.onChanged.removeListener(onChange);
    chrome.tabs.onActivated.removeListener(onTab);
    chrome.tabs.onUpdated.removeListener(onTab);
  };
}
