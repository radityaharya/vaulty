import type { TwoFactorInput } from '@vaulty/core/api/client';
import type { Settings } from './storage';
import { CARD_KEYS, IDENTITY_KEYS, type IdentityKey } from '@vaulty/core/vault/types';
import type { PassphraseOptions, PasswordOptions } from '@vaulty/core/generator';

export type Status = 'loggedOut' | 'locked' | 'unlocked';

/** Requests accepted by the background. Anything else is rejected. */
export type Req =
  | { t: 'status' }
  | { t: 'login'; email: string; password: string; twoFactor?: TwoFactorInput }
  | { t: 'sendEmailCode' }
  | { t: 'cancelLogin' }
  | { t: 'externalTwoFactor'; provider: 2 | 6 | 7; remember: boolean }
  | { t: 'tfWebauthnRequest' }
  | { t: 'tfWebauthnResult'; id: string; token: string | null; error: string | null }
  | { t: 'unlock'; password: string }
  | { t: 'lock' }
  | { t: 'logout' }
  | { t: 'sync' }
  | { t: 'uriRepairCount' }
  | { t: 'repairUris' }
  | { t: 'list' }
  | { t: 'cipher'; id: string }
  | { t: 'grantItem'; id: string; password: string }
  | { t: 'touch' }
  | { t: 'getSettings' }
  | { t: 'setSettings'; patch: Partial<Settings> }
  | { t: 'summary' }
  | { t: 'health'; exposed: boolean; cached: boolean }
  | { t: 'strength'; id?: string; password?: string }
  | { t: 'fillTab'; id: string }
  | { t: 'siteMatches' }
  | { t: 'usage' }
  | { t: 'icons' }
  | { t: 'used'; id: string }
  | { t: 'clipboardClear'; sec: number }
  | { t: 'saveCipher'; cipher: CipherInput }
  | { t: 'deleteCipher'; id: string; permanent: boolean }
  | { t: 'restoreCipher'; id: string }
  | { t: 'bulk'; op: 'move' | 'trash' | 'restore' | 'delete'; ids: string[]; folderId: string | null }
  | { t: 'setFavorite'; id: string; favorite: boolean }
  | { t: 'saveFolder'; id: string | null; name: string }
  | { t: 'deleteFolder'; id: string }
  | { t: 'totp'; id: string }
  | { t: 'addAttachment'; id: string; fileName: string; data: string }
  | { t: 'getAttachment'; id: string; attachmentId: string }
  | { t: 'deleteAttachment'; id: string; attachmentId: string }
  | { t: 'pkRequest'; req: string }
  | { t: 'pkVerify'; req: string; cipherId: string | null; password: string }
  | { t: 'pkDecide'; req: string; action: 'approve' | 'cancel' | 'fallback'; cipherId: string | null; credentialId: string | null }
  /** From the card: carry on in a Vaulty window, where the master password can be typed. `pick` is the chosen row. */
  | { t: 'pkPopout'; req: string; pick: number | null }
  | { t: 'pkSize'; req: string; height: number }
  | { t: 'generate'; kind: 'password'; opts: PasswordOptions }
  | { t: 'generate'; kind: 'passphrase'; opts: PassphraseOptions };

/** What the editor may send. Server-managed fields (dates, keys, history, passkeys) are never accepted. */
export interface CipherInput {
  id: string | null;
  type: number;
  name: string;
  notes: string;
  folderId: string | null;
  organizationId: string | null;
  collectionIds: string[];
  favorite: boolean;
  reprompt: number;
  login?: { username: string; password: string; totp: string; uris: { uri: string; match: number | null }[] };
  card?: Record<(typeof CARD_KEYS)[number], string>;
  identity?: Record<IdentityKey, string>;
  fields: { name: string; value: string; type: number; linkedId?: number | null }[];
}

export interface PkChoice { id: string; credentialId: string | null; label: string; sub: string; isNew: boolean; reprompt?: boolean }
export interface PkView {
  kind: 'create' | 'get'; status: Status; origin: string; rpId: string; rpName: string;
  userName: string; mustVerify: boolean; choices: PkChoice[];
  /** Set when the site asks for a new passkey but already knows one in this vault. */
  existing: PkChoice | null;
}

export interface TotpInfo { code: string; period: number; expiresAt: number; steam: boolean }

export type Res<T = unknown> = { ok: true; data: T } | { ok: false; error: string };

/** Secret-free projection of a cipher for the list UI and search. */
export interface ListItem {
  id: string;
  type: number;
  name: string;
  username: string;
  /** Safe second line for cards: last four digits and expiry. Empty when the item asks for the master password. */
  hint: string;
  hosts: string[];
  folderId: string | null;
  organizationId: string | null;
  collectionIds: string[];
  favorite: boolean;
  deleted: boolean;
  hasTotp: boolean;
  /** ISO revision date, for the Recent sort. */
  revised: string;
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

export interface HealthItem { id: string; name: string; hosts: string[]; username: string; strength: number; reuse: number; reusedWith: string | null; exposed: number | null; hasTotp: boolean }
export interface HealthData { items: HealthItem[]; checkedExposed: boolean; checkedAt: number }

/** Item id to the time it was last filled or copied from. Kept on this device only. */
export type Usage = Record<string, number>;

export interface SiteMatches { host: string; ids: string[] }

interface AccountInfo { email: string; serverUrl: string }
export interface SyncInfo { at: number; error: string | null }
export interface StatusInfo { status: Status; account: AccountInfo | null; sync: SyncInfo }

const isStr = (v: unknown): v is string => typeof v === 'string';
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max = 10000): string | null => (isStr(v) && v.length <= max ? v : null);
const optId = (v: unknown): string | null | undefined => (v === null ? null : isStr(v) && v.length <= 64 ? v : undefined);
const num = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null);

function parseCipherInput(raw: unknown): CipherInput | null {
  if (!isObj(raw)) return null;
  const type = num(raw.type, 1, 5);
  const name = str(raw.name, 1000);
  const notes = str(raw.notes ?? '', 10000);
  const folderId = optId(raw.folderId ?? null);
  const organizationId = optId(raw.organizationId ?? null);
  const id = optId(raw.id ?? null);
  const reprompt = num(raw.reprompt ?? 0, 0, 1);
  if (type === null || name === null || notes === null || folderId === undefined || organizationId === undefined || id === undefined || reprompt === null) return null;
  if (!Array.isArray(raw.collectionIds) || !raw.collectionIds.every((c) => isStr(c) && c.length <= 64)) return null;
  if (!Array.isArray(raw.fields) || raw.fields.length > 100) return null;
  const fields: CipherInput['fields'] = [];
  for (const f of raw.fields) {
    if (!isObj(f)) return null;
    const n = str(f.name, 1000), v = str(f.value, 5000), t = num(f.type, 0, 3);
    const linkedId = f.linkedId == null ? null : num(f.linkedId, 0, 10_000);
    if (n === null || v === null || t === null || (f.linkedId != null && linkedId === null)) return null;
    fields.push({ name: n, value: v, type: t, linkedId });
  }
  const out: CipherInput = {
    id, type, name, notes, folderId, organizationId, collectionIds: raw.collectionIds as string[],
    favorite: raw.favorite === true, reprompt, fields,
  };
  if (type === 1) {
    if (!isObj(raw.login)) return null;
    const l = raw.login;
    const username = str(l.username, 1000), password = str(l.password, 1000), totp = str(l.totp, 2000);
    if (username === null || password === null || totp === null || !Array.isArray(l.uris) || l.uris.length > 50) return null;
    const uris: { uri: string; match: number | null }[] = [];
    for (const u of l.uris) {
      if (!isObj(u)) return null;
      const uri = str(u.uri, 10000);
      const match = u.match === null || u.match === undefined ? null : num(u.match, 0, 5);
      if (uri === null || (u.match != null && match === null)) return null;
      uris.push({ uri, match });
    }
    out.login = { username, password, totp, uris };
  } else if (type === 3) {
    if (!isObj(raw.card)) return null;
    const card: Record<string, string> = {};
    for (const k of CARD_KEYS) { const v = str(raw.card[k] ?? '', 1000); if (v === null) return null; card[k] = v; }
    out.card = card as CipherInput['card'];
  } else if (type === 4) {
    if (!isObj(raw.identity)) return null;
    const identity: Record<string, string> = {};
    for (const k of IDENTITY_KEYS) { const v = str(raw.identity[k] ?? '', 1000); if (v === null) return null; identity[k] = v; }
    out.identity = identity as CipherInput['identity'];
  }
  return out;
}

function parseGenerate(m: Record<string, unknown>): Req | null {
  const o = m.opts;
  if (!isObj(o)) return null;
  if (m.kind === 'password') {
    const length = num(o.length, 5, 128), minNumber = num(o.minNumber, 0, 9), minSpecial = num(o.minSpecial, 0, 9);
    if (length === null || minNumber === null || minSpecial === null) return null;
    return { t: 'generate', kind: 'password', opts: {
      length, minNumber, minSpecial, lowercase: o.lowercase === true, uppercase: o.uppercase === true,
      numbers: o.numbers === true, special: o.special === true, avoidAmbiguous: o.avoidAmbiguous === true,
    } };
  }
  if (m.kind === 'passphrase') {
    const numWords = num(o.numWords, 3, 20), sep = str(o.wordSeparator, 1);
    if (numWords === null || sep === null) return null;
    return { t: 'generate', kind: 'passphrase', opts: { numWords, wordSeparator: sep, capitalize: o.capitalize === true, includeNumber: o.includeNumber === true } };
  }
  return null;
}

/** Runtime validation: messages come from untrusted contexts. */
export function parseReq(raw: unknown): Req | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  switch (m.t) {
    case 'status': case 'sendEmailCode': case 'cancelLogin': case 'tfWebauthnRequest': case 'lock': case 'logout':
    case 'sync': case 'uriRepairCount': case 'repairUris': case 'list': case 'touch': case 'getSettings': case 'summary': case 'siteMatches': case 'usage': case 'icons':
      return { t: m.t } as Req;
    case 'health': return typeof m.exposed === 'boolean' ? { t: 'health', exposed: m.exposed, cached: m.cached === true } : null;
    case 'strength': {
      if (m.id !== undefined && !isStr(m.id)) return null;
      const password = m.password === undefined ? undefined : str(m.password, 1000);
      if (password === null || (m.id === undefined && password === undefined)) return null;
      return { t: 'strength', id: m.id as string | undefined, password };
    }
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
    case 'externalTwoFactor':
      return (m.provider === 2 || m.provider === 6 || m.provider === 7) && typeof m.remember === 'boolean'
        ? { t: 'externalTwoFactor', provider: m.provider, remember: m.remember } : null;
    case 'tfWebauthnResult': {
      const tok = m.token === null ? null : isStr(m.token) && m.token.length <= 20_000 ? m.token : undefined;
      const err = m.error === null ? null : isStr(m.error) && m.error.length <= 500 ? m.error : undefined;
      return isStr(m.id) && m.id.length <= 64 && tok !== undefined && err !== undefined ? { t: 'tfWebauthnResult', id: m.id, token: tok, error: err } : null;
    }
    case 'clipboardClear':
      return typeof m.sec === 'number' && m.sec >= 0 && m.sec <= 600 ? { t: 'clipboardClear', sec: m.sec } : null;
    case 'saveCipher': {
      const cipher = parseCipherInput(m.cipher);
      return cipher ? { t: 'saveCipher', cipher } : null;
    }
    case 'deleteCipher':
      return isStr(m.id) && typeof m.permanent === 'boolean' ? { t: 'deleteCipher', id: m.id, permanent: m.permanent } : null;
    case 'restoreCipher': case 'deleteFolder': case 'totp': case 'fillTab': case 'used':
      return isStr(m.id) ? ({ t: m.t, id: m.id } as Req) : null;
    case 'setFavorite':
      return isStr(m.id) && typeof m.favorite === 'boolean' ? { t: 'setFavorite', id: m.id, favorite: m.favorite } : null;
    case 'bulk': {
      const folderId = optId(m.folderId);
      const ids = m.ids;
      if (folderId === undefined || !Array.isArray(ids) || !ids.length || ids.length > 10_000 || !ids.every((i) => isStr(i) && i.length <= 64)) return null;
      return m.op === 'move' || m.op === 'trash' || m.op === 'restore' || m.op === 'delete' ? { t: 'bulk', op: m.op, ids: ids as string[], folderId } : null;
    }
    case 'saveFolder': {
      const name = str(m.name, 1000);
      const id = m.id === null ? null : isStr(m.id) ? m.id : undefined;
      return name && name.trim() && id !== undefined ? { t: 'saveFolder', id, name: name.trim() } : null;
    }
    case 'generate':
      return parseGenerate(m);
    case 'pkRequest':
      return isStr(m.req) && m.req.length <= 64 ? { t: 'pkRequest', req: m.req } : null;
    case 'pkPopout':
      return isStr(m.req) && m.req.length <= 64 && (m.pick === null || (Number.isInteger(m.pick) && (m.pick as number) >= 0)) ? { t: 'pkPopout', req: m.req, pick: m.pick as number | null } : null;
    case 'pkSize':
      return isStr(m.req) && m.req.length <= 64 && Number.isInteger(m.height) && (m.height as number) > 0 && (m.height as number) <= 4000 ? { t: 'pkSize', req: m.req, height: m.height as number } : null;
    case 'pkVerify':
      return isStr(m.req) && m.req.length <= 64 && (m.cipherId === null || isStr(m.cipherId)) && isStr(m.password) ? { t: 'pkVerify', req: m.req, cipherId: m.cipherId, password: m.password } : null;
    case 'pkDecide': {
      const ok = isStr(m.req) && m.req.length <= 64 && (m.action === 'approve' || m.action === 'cancel' || m.action === 'fallback');
      const a = m.cipherId === null || isStr(m.cipherId), b = m.credentialId === null || isStr(m.credentialId);
      return ok && a && b ? { t: 'pkDecide', req: m.req as string, action: m.action as 'approve', cipherId: m.cipherId as string | null, credentialId: m.credentialId as string | null } : null;
    }
    case 'addAttachment':
      return isStr(m.id) && isStr(m.fileName) && m.fileName.length > 0 && m.fileName.length <= 255 && isStr(m.data) && m.data.length <= 40_000_000
        ? { t: 'addAttachment', id: m.id, fileName: m.fileName, data: m.data } : null;
    case 'getAttachment': case 'deleteAttachment':
      return isStr(m.id) && isStr(m.attachmentId) ? ({ t: m.t, id: m.id, attachmentId: m.attachmentId } as Req) : null;
    case 'grantItem':
      return isStr(m.id) && isStr(m.password) ? { t: 'grantItem', id: m.id, password: m.password } : null;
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
