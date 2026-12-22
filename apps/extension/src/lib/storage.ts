import type { KdfConfig } from '@vaulty/core/crypto';
import type { HealthData } from './messages';
import type { WireSync } from '@vaulty/core/vault/types';

export interface Settings {
  serverUrl: string;
  /** minutes; 0 = on browser restart only ("never" while running), -1 = never */
  lockTimeoutMin: number;
  lockOnIdle: boolean;
  clipboardClearSec: number; // 0 = never
  theme: 'system' | 'light' | 'dark';
  surface: 'popup' | 'sidepanel';
  /** Popup layout: list and item side by side (760px) or one at a time (400px). */
  twoPane: boolean;
  /** Health may send a hash prefix of each password to haveibeenpwned.com. Off until the user opts in. */
  breachCheck: boolean;
  autofillMenu: boolean;
  savePrompt: boolean;
  passkeys: boolean;
  /** Website icons, fetched by the user's own server. */
  siteIcons: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  serverUrl: 'http://localhost:8080',
  lockTimeoutMin: 15,
  lockOnIdle: true,
  clipboardClearSec: 30,
  theme: 'system',
  surface: 'popup',
  twoPane: false,
  breachCheck: false,
  autofillMenu: true,
  savePrompt: true,
  passkeys: true,
  siteIcons: true,
};

/** Everything here is already encrypted or non-secret. Never decrypted data. */
export interface Account {
  userId: string | null;
  email: string;
  serverUrl: string;
  kdf: KdfConfig;
  encUserKey: string;
  encPrivateKey: string | null;
  refreshToken: string;
  deviceId: string;
}

export interface LocalSchema {
  settings: Settings;
  account: Account | null;
  sync: WireSync | null;
  syncedAt: number;
  deviceId: string;
  /** "Remember this device" 2FA tokens by email. Kept across logout (like the official clients); a token alone cannot log in. */
  rememberTokens: Record<string, string>;
  /** Hostnames the user chose "Never for this site" on the save prompt. */
  neverSave: string[];
  /** Item id to last use. Ids and times only. */
  usage: Record<string, number>;
  /** Website icons by hostname, encrypted with the user key. */
  icons: string;
}

export interface SessionSchema {
  userKey: string; // base64; storage.session is memory-only, trusted contexts only
  accessToken: string;
  accessExpiresAt: number;
  status: 'loggedOut' | 'locked' | 'unlocked';
  /** When the vault must be locked, even if the alarm was missed during sleep. */
  lockAt: number;
  /** When the master password was last typed correctly. */
  verifiedAt: number;
  /** Why the last sync failed, or null when it worked. */
  syncError: string | null;
  syncedAt: number;
  vaultVersion: number;
  /** Goes up when new website icons are ready. */
  iconsAt: number;
  /** Last password health result (scores and names, no passwords). In memory only; cleared on lock. */
  health: { version: number; data: HealthData };
  /** A just-submitted login waiting for the user to confirm saving it. In memory only; cleared on lock and after 2 minutes. */
  pending: PendingSave;
  /** A WebAuthn 2FA challenge waiting for the twofactor.html window. */
  tfWebauthn: { id: string; data: unknown };
}

export interface PendingSave {
  tabId: number; url: string; username: string; password: string;
  mode: 'new' | 'update'; existingId: string | null; existingName: string | null; at: number;
}

export async function getLocal<K extends keyof LocalSchema>(k: K): Promise<LocalSchema[K] | undefined> {
  const r = await chrome.storage.local.get(k);
  return r[k] as LocalSchema[K] | undefined;
}
export const setLocal = <K extends keyof LocalSchema>(k: K, v: LocalSchema[K]) => chrome.storage.local.set({ [k]: v });
export const removeLocal = (...k: (keyof LocalSchema)[]) => chrome.storage.local.remove(k);

export async function getSession<K extends keyof SessionSchema>(k: K): Promise<SessionSchema[K] | undefined> {
  const r = await chrome.storage.session.get(k);
  return r[k] as SessionSchema[K] | undefined;
}
export const setSession = (v: Partial<SessionSchema>) => chrome.storage.session.set(v);
export const removeSession = (...k: (keyof SessionSchema)[]) => chrome.storage.session.remove(k);

export async function getSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...((await getLocal('settings')) ?? {}) };
}
