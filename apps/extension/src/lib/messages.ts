import type { TwoFactorInput } from '@vaulty/core/api/client';
import type { Settings } from './storage';
import type { VaultView } from '@vaulty/core/vault/types';

export type Status = 'loggedOut' | 'locked' | 'unlocked';

/** Requests accepted by the background. Anything else is rejected. */
export type Req =
  | { t: 'status' }
  | { t: 'login'; email: string; password: string; twoFactor?: TwoFactorInput }
  | { t: 'sendEmailCode' }
  | { t: 'cancelLogin' }
  | { t: 'unlock'; password: string }
  | { t: 'lock' }
  | { t: 'logout' }
  | { t: 'sync' }
  | { t: 'list' }
  | { t: 'cipher'; id: string }
  | { t: 'touch' }
  | { t: 'getSettings' }
  | { t: 'setSettings'; patch: Partial<Settings> }
  | { t: 'summary' }
  | { t: 'clipboardClear'; sec: number };

export type Res<T = unknown> = { ok: true; data: T } | { ok: false; error: string };

/** Secret-free projection of a cipher for the list UI and search. */
export interface ListItem {
  id: string;
  type: number;
  name: string;
  username: string;
  hosts: string[];
  folderId: string | null;
  organizationId: string | null;
  collectionIds: string[];
  favorite: boolean;
  deleted: boolean;
  hasTotp: boolean;
  reprompt: boolean;
  failed: boolean;
}
export interface ListData {
  items: ListItem[];
  folders: { id: string; name: string }[];
  collections: { id: string; organizationId: string; name: string }[];
  orgs: { id: string; name: string }[];
  syncedAt: number;
}

export interface AccountInfo { email: string; serverUrl: string }
export interface StatusInfo { status: Status; account: AccountInfo | null }

const isStr = (v: unknown): v is string => typeof v === 'string';

/** Runtime validation: messages come from untrusted contexts. */
export function parseReq(raw: unknown): Req | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  switch (m.t) {
    case 'status': case 'sendEmailCode': case 'cancelLogin': case 'lock': case 'logout':
    case 'sync': case 'list': case 'touch': case 'getSettings': case 'summary':
      return { t: m.t } as Req;
    case 'login': {
      if (!isStr(m.email) || !isStr(m.password)) return null;
      let twoFactor: TwoFactorInput | undefined;
      if (m.twoFactor !== undefined) {
        const tf = m.twoFactor as Record<string, unknown>;
        if (!tf || typeof tf.provider !== 'number' || !isStr(tf.token)) return null;
        twoFactor = { provider: tf.provider, token: tf.token, remember: !!tf.remember };
      }
      return { t: 'login', email: m.email, password: m.password, twoFactor };
    }
    case 'clipboardClear':
      return typeof m.sec === 'number' && m.sec > 0 && m.sec <= 600 ? { t: 'clipboardClear', sec: m.sec } : null;
    case 'cipher':
      return isStr(m.id) ? { t: 'cipher', id: m.id } : null;
    case 'unlock':
      return isStr(m.password) ? { t: 'unlock', password: m.password } : null;
    case 'setSettings':
      return m.patch && typeof m.patch === 'object' ? { t: 'setSettings', patch: m.patch as Partial<Settings> } : null;
    default:
      return null;
  }
}

export async function send<T = unknown>(req: Req): Promise<T> {
  const res = (await chrome.runtime.sendMessage(req)) as Res<T> | undefined;
  if (!res) throw new Error('No response from background');
  if (!res.ok) throw new Error(res.error);
  return res.data;
}

export type { VaultView };
