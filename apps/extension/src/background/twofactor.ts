// Second factors that need a browser surface: Duo (universal prompt in a tab) and WebAuthn (server connector page in a window).
// Neither result is a secret key: both are one-shot tokens the server verifies.
import { getSettings } from '@/lib/storage';
import { validDuoUrl, duoTokenFromUrl } from './duo-url';

const TIMEOUT_MS = 3 * 60_000;
export function duoToken(authUrl: unknown, serverUrl: string): Promise<string> {
  if (!validDuoUrl(authUrl)) return Promise.reject(new Error('The server returned an unexpected Duo address'));
  return new Promise((resolve, reject) => {
    let tabId: number | undefined;
    const done = (fn: () => void) => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      clearTimeout(timer);
      fn();
    };
    const onUpdated = (id: number, change: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => {
      if (id !== tabId) return;
      const t = duoTokenFromUrl(change.url ?? tab.url ?? '', serverUrl);
      if (t) done(() => { void chrome.tabs.remove(id).catch(() => {}); resolve(t); });
    };
    const onRemoved = (id: number) => { if (id === tabId) done(() => reject(new Error('Duo was closed before it finished'))); };
    const timer = setTimeout(() => done(() => { if (tabId !== undefined) void chrome.tabs.remove(tabId).catch(() => {}); reject(new Error('Duo timed out')); }), TIMEOUT_MS);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
    chrome.tabs.create({ url: authUrl }).then((t) => { tabId = t.id; }, (e) => done(() => reject(e)));
  });
}

interface Waiter {
  id: string; data: unknown; windowId?: number;
  resolve: (token: string) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout>;
}
let current: Waiter | null = null;

export function webauthnToken(data: unknown): Promise<string> {
  current?.reject(new Error('Cancelled'));
  return new Promise((resolve, reject) => {
    const w: Waiter = {
      id: crypto.randomUUID(), data, resolve, reject,
      timer: setTimeout(() => finish(new Error('The security key request timed out')), TIMEOUT_MS),
    };
    current = w;
    chrome.windows.create({ url: chrome.runtime.getURL('/twofactor.html'), type: 'popup', width: 420, height: 400, focused: true }).then(
      (win) => { w.windowId = win?.id; },
      (e) => finish(e instanceof Error ? e : new Error(String(e))),
    );
  });
}

function finish(err: Error | null, token?: string) {
  const w = current;
  if (!w) return;
  current = null;
  clearTimeout(w.timer);
  if (w.windowId !== undefined) void chrome.windows.remove(w.windowId).catch(() => {});
  if (err) w.reject(err); else w.resolve(token!);
}

export async function tfView(): Promise<{ id: string; data: unknown; serverUrl: string }> {
  if (!current) throw new Error('No security key request is pending');
  return { id: current.id, data: current.data, serverUrl: (await getSettings()).serverUrl };
}

export function tfResult(id: string, token: string | null, error: string | null) {
  if (!current || current.id !== id) return;
  if (token) finish(null, token); else finish(new Error(error || 'Security key request failed'));
}

export function registerTwoFactorListeners() {
  chrome.windows.onRemoved.addListener((id) => {
    if (current && current.windowId === id) { current.windowId = undefined; finish(new Error('The security key window was closed')); }
  });
}
