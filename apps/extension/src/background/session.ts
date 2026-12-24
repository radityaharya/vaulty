import { ApiClient, ApiError, InvalidGrantError, TwoFactorRequiredError, TwoFactorProvider, type TwoFactorInput } from '@vaulty/core/api/client';
import { loadSdk } from '@vaulty/core/sdk/wasm';
import { refuseV2, type AccountKeysInfo } from '@vaulty/core/vault/v2';
import { decryptOrgKey, decryptPrivateKey, deriveMasterKey, newGuid, normalizeEmail, serverAuthHash, unlockUserKey, type KdfConfig } from '@vaulty/core/crypto';
import { fromB64, toB64 } from '@vaulty/core/b64';
import { decryptCipher, encryptCipher, needsUriRepair, repairUris, type KeyRing } from '@vaulty/core/vault/codec';
import { encryptString, encryptFileData, decryptFileData, newCipherKey, unwrapKey, wrapKey } from '@vaulty/core/crypto';
import { itemKey } from '@vaulty/core/vault/codec';
import { generateTotp } from '@vaulty/core/totp';
import { duoToken, webauthnToken } from './twofactor';
import { decryptString } from '@vaulty/core/crypto';
import { assessRisk } from '@vaulty/core/risk';
import { hostsOf } from '@/lib/hosts';
import type { CipherInput, HealthData, ListData, TotpInfo } from '@/lib/messages';
import type { CipherView, Fido2View, VaultView, WireCipher, WireSync } from '@vaulty/core/vault/types';
import {
  getLocal, getSession, getSettings, removeLocal, removeSession, setLocal, setSession, type Account,
} from '@/lib/storage';

type Status = 'loggedOut' | 'locked' | 'unlocked';

type LoginResult =
  | { ok: true }
  | { ok: false; twoFactor: { providers: number[]; data: Record<string, any> } };

interface PendingLogin {
  email: string; password: string; authHash: string; kdf: KdfConfig; serverUrl: string; deviceId: string;
  providerData?: Record<string, any>;
}

const LOCK_ALARM = 'vaulty-lock';
const SYNC_ALARM = 'vaulty-sync';
const SYNC_EVERY_MIN = 30;
const STALE_MS = 10 * 60_000;
/** How long one master password check opens an item that asks for it. */
const GRANT_MS = 5 * 60_000;
const VERIFIED_MS = 15 * 60_000;

function cardHint(c: CipherView): string {
  if (!c.card) return '';
  const digits = c.card.number.replace(/\D/g, ''), { expMonth: m, expYear: y } = c.card;
  return [digits.length > 8 && `•••• ${digits.slice(-4)}`, m && y && `${m.padStart(2, '0')}/${y.slice(-2)}`].filter(Boolean).join(' · ');
}

class SessionManager {
  private userKey: Uint8Array | null = null;
  private accessToken: string | null = null;
  private accessExpiresAt = 0;
  private ring: KeyRing | null = null;
  private view: VaultView | null = null;
  private pending: PendingLogin | null = null;
  private refreshing: Promise<void> | null = null;
  /** Goes up on every lock. Work that started before a lock must not hand out or store keys afterwards. */
  private epoch = 0;
  private grants = new Map<string, number>();
  private syncTriedAt = 0;
  private keepAlive: ReturnType<typeof setInterval> | undefined;
  private keyQueue: Promise<unknown> = Promise.resolve();
  private vaultQueue: Promise<unknown> = Promise.resolve();
  /** Goes up whenever the encrypted cache changes, so a view built from an older copy is not kept. */
  private rev = 0;

  /** Lock, unlock and token changes run one at a time, so the last one asked for wins. */
  private withKeys<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.keyQueue.then(fn, fn);
    this.keyQueue = p.catch(() => {});
    return p;
  }

  /** Changes to the encrypted cache run one at a time, so none is lost. */
  private withVault<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.vaultQueue.then(fn, fn);
    this.vaultQueue = p.catch(() => {});
    return p;
  }

  private assertEpoch(epoch: number) {
    if (epoch !== this.epoch) throw new Error('Vault is locked');
  }

  private wipe() {
    this.userKey = null;
    this.accessToken = null;
    this.ring = null;
    this.view = null;
    this.grants.clear();
  }

  private async lockIfOverdue() {
    const lockAt = await getSession('lockAt');
    if (lockAt && Date.now() >= lockAt) await this.lock();
  }

  // ---------- status ----------
  async status(): Promise<Status> {
    const account = await getLocal('account');
    if (!account) return 'loggedOut';
    await this.lockIfOverdue();
    await this.keyQueue;
    if (this.userKey || (await getSession('userKey'))) return 'unlocked';
    return 'locked';
  }

  private async publish(status: Status) {
    const v = ((await getSession('vaultVersion')) ?? 0) + 1;
    await setSession({ status, vaultVersion: v });
  }

  /** Restore the in-memory key from storage.session after the service worker restarted. */
  async restore(): Promise<void> {
    await this.lockIfOverdue();
    await this.keyQueue;
    if (this.userKey) return;
    const epoch = this.epoch;
    const [k, at, exp] = await Promise.all([getSession('userKey'), getSession('accessToken'), getSession('accessExpiresAt')]);
    if (k) {
      await loadSdk();
      if (epoch !== this.epoch) return;
      this.userKey = fromB64(k);
      this.accessToken = at ?? null;
      this.accessExpiresAt = exp ?? 0;
    }
  }

  // ---------- auth ----------
  async login(email: string, password: string, twoFactor?: TwoFactorInput): Promise<LoginResult> {
    await loadSdk();
    const settings = await getSettings();
    const api = new ApiClient(settings.serverUrl);
    email = normalizeEmail(email);

    let p = this.pending && this.pending.email === email ? this.pending : null;
    if (!p) {
      const deviceId = (await getLocal('deviceId')) ?? newGuid();
      await setLocal('deviceId', deviceId);
      const kdf = await api.prelogin(email);
      const masterKey = deriveMasterKey(password, email, kdf);
      const authHash = await serverAuthHash(masterKey, password);
      p = { email, password, authHash, kdf, serverUrl: settings.serverUrl, deviceId };
    }
    if (!twoFactor) {
      const remembered = (await getLocal('rememberTokens'))?.[email];
      if (remembered) twoFactor = { provider: TwoFactorProvider.Remember, token: remembered };
    }

    try {
      const tok = await api.passwordLogin({ email, authHash: p.authHash, deviceId: p.deviceId, deviceName: 'Chrome', twoFactor });
      refuseV2({ privateKey: tok.privateKey, accountKeys: tok.raw?.AccountKeys ?? tok.raw?.accountKeys });
      const encUserKey: string | null =
        tok.raw?.UserDecryptionOptions?.MasterPasswordUnlock?.MasterKeyWrappedUserKey ?? tok.key;
      if (!encUserKey) throw new Error('Server did not return an encryption key');
      const userKey = unlockUserKey(encUserKey, p.password, email, tok.kdf);

      const account: Account = {
        userId: null, email, serverUrl: p.serverUrl, kdf: tok.kdf, encUserKey,
        encPrivateKey: tok.privateKey ?? tok.raw?.AccountKeys?.publicKeyEncryptionKeyPair?.wrappedPrivateKey ?? null,
        refreshToken: tok.refreshToken, deviceId: p.deviceId,
      };
      if (tok.twoFactorToken) await setLocal('rememberTokens', { ...((await getLocal('rememberTokens')) ?? {}), [email]: tok.twoFactorToken });
      this.pending = null;
      await setLocal('account', account);
      await this.setUnlocked(userKey, tok.accessToken, tok.expiresIn);
      await this.sync();
      return { ok: true };
    } catch (e) {
      if (e instanceof TwoFactorRequiredError) {
        // A stale remember-token is rejected as "two factor required" again: drop it.
        if (twoFactor?.provider === TwoFactorProvider.Remember) {
          const { [email]: _stale, ...rest } = (await getLocal('rememberTokens')) ?? {};
          await setLocal('rememberTokens', rest);
        }
        p.providerData = e.providerData;
        this.pending = p;
        this.holdPending();
        return { ok: false, twoFactor: { providers: e.providers, data: e.providerData } };
      }
      if (!(e instanceof ApiError) || e instanceof InvalidGrantError) this.pending = null;
      throw e;
    }
  }

  /** The pending login holds the master password, so it stays in memory only. Keep the worker up while the user fetches a code. */
  private holdPending() {
    clearInterval(this.keepAlive);
    const until = Date.now() + 5 * 60_000;
    this.keepAlive = setInterval(() => {
      if (!this.pending || Date.now() > until) { clearInterval(this.keepAlive); this.pending = null; return; }
      void chrome.runtime.getPlatformInfo();
    }, 20_000);
  }

  async sendEmailCode(): Promise<void> {
    if (!this.pending) throw new Error('No login in progress');
    const api = new ApiClient(this.pending.serverUrl);
    await api.sendEmailLogin(this.pending.email, this.pending.authHash, this.pending.deviceId);
  }

  /** Duo and WebAuthn need a browser surface; the resulting one-shot token is submitted like any other code. */
  async externalTwoFactor(provider: 2 | 6 | 7, remember: boolean): Promise<LoginResult> {
    const p = this.pending;
    if (!p) throw new Error('No login in progress');
    const data = p.providerData?.[String(provider)] ?? p.providerData?.[provider];
    if (!data) throw new Error('This method is not available for the account');
    const token = provider === 7
      ? await webauthnToken(data)
      : await duoToken(data.AuthUrl ?? data.authUrl, p.serverUrl);
    return this.login(p.email, p.password, { provider, token, remember });
  }

  cancelLogin() { this.pending = null; }

  private setUnlocked(userKey: Uint8Array, accessToken: string, expiresIn: number) {
    return this.withKeys(async () => {
    this.userKey = userKey;
    this.accessToken = accessToken;
    this.accessExpiresAt = Date.now() + (expiresIn - 60) * 1000;
    await setSession({ verifiedAt: Date.now(), userKey: toB64(userKey), accessToken, accessExpiresAt: this.accessExpiresAt });
    this.ring = null;
    this.view = null;
    await this.publish('unlocked');
    await this.scheduleLock();
    });
  }

  /** Unlock with the master password (no network needed). */
  async unlock(password: string): Promise<void> {
    await loadSdk();
    const account = await getLocal('account');
    if (!account) throw new Error('Not logged in');
    let userKey: Uint8Array;
    try {
      userKey = unlockUserKey(account.encUserKey, password, account.email, account.kdf);
    } catch {
      throw new Error('Incorrect master password');
    }
    await this.withKeys(async () => {
      this.userKey = userKey;
      await setSession({ userKey: toB64(userKey), verifiedAt: Date.now() });
      this.ring = null;
      this.view = null;
      await this.publish('unlocked');
      await this.scheduleLock();
    });
    // refresh tokens + data in the background; the vault is usable from cache immediately
    this.sync().catch(() => {});
  }

  async lock(): Promise<void> {
    this.epoch++;
    this.wipe();
    await this.withKeys(async () => {
      this.wipe();
      await removeSession('userKey', 'accessToken', 'accessExpiresAt', 'pending', 'lockAt', 'verifiedAt', 'health');
      await chrome.alarms.clear(LOCK_ALARM);
      if (await getLocal('account')) await this.publish('locked');
    });
  }

  async logout(): Promise<void> {
    this.pending = null;
    await this.lock();
    // keep deviceId + settings; drop account, cache
    await removeLocal('account', 'sync', 'syncedAt', 'usage', 'icons');
    await this.publish('loggedOut');
  }

  /** Encrypts local data that is not part of the vault with the user key. */
  async seal(text: string): Promise<string> {
    await this.restore();
    if (!this.userKey) throw new Error('Vault is locked');
    return encryptString(text, this.userKey);
  }
  async unseal(sealed: string): Promise<string> {
    await this.restore();
    if (!this.userKey) throw new Error('Vault is locked');
    return decryptString(sealed, this.userKey);
  }

  // ---------- locking ----------
  async scheduleLock() {
    const { lockTimeoutMin } = await getSettings();
    await chrome.alarms.clear(LOCK_ALARM);
    if (lockTimeoutMin > 0) {
      await setSession({ lockAt: Date.now() + lockTimeoutMin * 60_000 });
      await chrome.alarms.create(LOCK_ALARM, { delayInMinutes: lockTimeoutMin });
    } else await removeSession('lockAt');
  }

  async onAlarm(name: string) {
    if (name === LOCK_ALARM) await this.lock();
    if (name === SYNC_ALARM && (await this.status()) === 'unlocked') await this.sync().catch(() => {});
  }

  /** Called on user activity so the timeout counts idle time in the vault. */
  async touch() {
    await this.lockIfOverdue();
    await this.withKeys(async () => { if (await getSession('userKey')) await this.scheduleLock(); });
    if (Date.now() - this.syncTriedAt > STALE_MS && Date.now() - ((await getLocal('syncedAt')) ?? 0) > STALE_MS && (await this.status()) === 'unlocked') {
      void this.sync().catch(() => {});
    }
  }

  async startSyncAlarm() {
    if (!(await chrome.alarms.get(SYNC_ALARM))) await chrome.alarms.create(SYNC_ALARM, { periodInMinutes: SYNC_EVERY_MIN });
  }

  // ---------- items that ask for the master password ----------
  isOpen(c: Pick<CipherView, 'id' | 'reprompt'>): boolean {
    return c.reprompt !== 1 || (this.grants.get(c.id) ?? 0) > Date.now();
  }

  async verifyPassword(password: string): Promise<void> {
    await loadSdk();
    const account = await getLocal('account');
    if (!account || (await this.status()) !== 'unlocked') throw new Error('Vault is locked');
    try { unlockUserKey(account.encUserKey, password, account.email, account.kdf); }
    catch { throw new Error('Incorrect master password'); }
    await setSession({ verifiedAt: Date.now() });
  }

  /** Typing the master password in the last few minutes counts as proof that the owner is here. */
  async recentlyVerified(): Promise<boolean> {
    return Date.now() - ((await getSession('verifiedAt')) ?? 0) < VERIFIED_MS;
  }

  openItem(id: string) { this.grants.set(id, Date.now() + GRANT_MS); }

  async grantItem(id: string, password: string): Promise<void> {
    await this.verifyPassword(password);
    this.openItem(id);
  }

  async requireOpen(id: string): Promise<void> {
    const c = await this.getCipher(id);
    if (c && !this.isOpen(c)) throw new Error('Enter your master password to use this item');
  }

  /** What the UI gets: the full item, or only its non-secret parts until the master password is confirmed. */
  async viewCipher(id: string): Promise<CipherView> {
    const c = await this.getCipher(id);
    if (!c) throw new Error('Item not found');
    if (this.isOpen(c)) return c;
    return {
      ...c, notes: '', fields: [], passwordHistory: [], attachments: [], card: undefined, identity: undefined, sshKey: undefined,
      login: c.login && { ...c.login, password: '', totp: '', fido2Credentials: [] }, needsPassword: true,
    };
  }

  // ---------- tokens ----------
  private async token(): Promise<{ api: ApiClient; accessToken: string }> {
    await this.restore();
    const account = await getLocal('account');
    if (!account) throw new Error('Not logged in');
    const api = new ApiClient(account.serverUrl);
    if (!this.accessToken || Date.now() >= this.accessExpiresAt) await this.refresh(api, account);
    return { api, accessToken: this.accessToken! };
  }

  private refresh(api: ApiClient, account: Account): Promise<void> {
    const epoch = this.epoch;
    this.refreshing ??= (async () => {
      try {
        const t = await api.refresh(account.refreshToken);
        await this.withKeys(async () => {
        // The server may have rotated the refresh token, so it is kept even if the vault was locked meanwhile.
        const current = await getLocal('account');
        if (current && t.refreshToken && t.refreshToken !== current.refreshToken) await setLocal('account', { ...current, refreshToken: t.refreshToken });
        this.assertEpoch(epoch);
        this.accessToken = t.accessToken;
        this.accessExpiresAt = Date.now() + (t.expiresIn - 60) * 1000;
        await setSession({ accessToken: this.accessToken, accessExpiresAt: this.accessExpiresAt });
        });
      } catch (e) {
        // The cached vault stays usable offline; only syncing needs a new login.
        if (e instanceof InvalidGrantError) throw new Error('Your session has expired. Log out and log in again to sync.');
        throw e;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  async request<T = any>(method: string, path: string, body?: object): Promise<T> {
    // The account may have been upgraded in another app since the last sync, so ask before sending anything encrypted.
    if (body && !('ids' in body)) refuseV2(await this.request<AccountKeysInfo>('GET', '/accounts/profile'));
    let { api, accessToken } = await this.token();
    try {
      return (await api.authed<T>(accessToken, method, path, body)).data;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        const account = (await getLocal('account'))!;
        this.accessToken = null;
        await this.refresh(api, account);
        return (await api.authed<T>(this.accessToken!, method, path, body)).data;
      }
      throw e;
    }
  }

  /** Authenticated fetch for non-JSON bodies (multipart upload, binary download). Retries once after a token refresh. */
  private async rawFetch(url: string, init: RequestInit & { form?: () => FormData }, withAuth = true): Promise<Response> {
    const go = async () => {
      const { accessToken } = withAuth ? await this.token() : { accessToken: '' };
      const headers = ApiClient.headers(withAuth ? { Authorization: `Bearer ${accessToken}` } : {});
      return fetch(url, { ...init, headers, body: init.form ? init.form() : init.body });
    };
    let res = await go();
    if (res.status === 401 && withAuth) {
      const account = (await getLocal('account'))!;
      this.accessToken = null;
      await this.refresh(new ApiClient(account.serverUrl), account);
      res = await go();
    }
    return res;
  }

  // ---------- vault ----------
  sync(): Promise<void> {
    return this.withVault(async () => {
    await this.restore();
    const epoch = this.epoch;
    this.syncTriedAt = Date.now();
    let wire: WireSync;
    try {
      wire = await this.request<WireSync>('GET', '/sync?excludeDomains=true');
      refuseV2(wire.profile, wire.ciphers);
    }
    catch (e) { await setSession({ syncError: e instanceof Error ? e.message : 'Sync failed' }); throw e; }
    const same = JSON.stringify(await getLocal('sync')) === JSON.stringify(wire);
    this.assertEpoch(epoch);
    await setLocal('sync', wire);
    await setLocal('syncedAt', Date.now());
    await setSession({ syncError: null, syncedAt: Date.now() });
    if (same && this.view) { this.view.syncedAt = Date.now(); return; }
    this.ring = null;
    this.invalidateView();
    await setSession({ syncedAt: Date.now(), vaultVersion: ((await getSession('vaultVersion')) ?? 0) + 1 });
    });
  }

  private async keyRing(wire: WireSync): Promise<KeyRing> {
    if (this.ring) return this.ring;
    refuseV2(wire.profile, wire.ciphers);
    await this.restore();
    if (!this.userKey) throw new Error('Vault is locked');
    const epoch = this.epoch, userKey = this.userKey;
    const orgKeys = new Map<string, Uint8Array>();
    const account = await getLocal('account');
    const encPriv = wire.profile?.privateKey ?? account?.encPrivateKey ?? null;
    if (encPriv && wire.profile?.organizations?.length) {
      const priv = decryptPrivateKey(encPriv, userKey);
      for (const o of wire.profile.organizations) {
        if (!o.key) continue;
        try { orgKeys.set(o.id, decryptOrgKey(o.key, priv)); } catch { /* skip org we can't open */ }
      }
    }
    this.assertEpoch(epoch);
    this.ring = { userKey, orgKeys };
    return this.ring;
  }

  async getRing(): Promise<KeyRing> {
    const wire = await getLocal('sync');
    if (!wire) throw new Error('No synced vault');
    return this.keyRing(wire);
  }

  async getVault(): Promise<VaultView> {
    await this.restore();
    if (this.view) return this.view;
    const epoch = this.epoch, rev = this.rev;
    const wire = await getLocal('sync');
    if (!wire) throw new Error('No synced vault');
    const ring = await this.keyRing(wire);
    const key = ring.userKey;
    const safe = (enc: string | null, k: Uint8Array) => { try { return enc ? decryptString(enc, k) : ''; } catch { return '[decryption failed]'; } };
    const syncedAt = (await getLocal('syncedAt')) ?? 0;
    this.assertEpoch(epoch);
    if (rev !== this.rev) return this.getVault();
    this.view = {
      ciphers: wire.ciphers.map((c) => decryptCipher(c, ring)),
      folders: wire.folders.map((f) => ({ id: f.id, name: safe(f.name, key), revisionDate: f.revisionDate })),
      collections: wire.collections.map((c) => ({
        id: c.id, organizationId: c.organizationId, readOnly: !!c.readOnly,
        name: safe(c.name, ring.orgKeys.get(c.organizationId) ?? key),
      })),
      orgs: wire.profile.organizations.map((o) => ({ id: o.id, name: o.name })),
      syncedAt,
    };
    return this.view;
  }

  invalidateView() { this.view = null; this.rev++; }

  async getList(): Promise<ListData> {
    const v = await this.getVault();
    return {
      items: v.ciphers.map((c) => ({
        id: c.id, type: c.type, name: c.name, username: c.login?.username ?? '', hint: c.reprompt === 1 ? '' : cardHint(c),
        hosts: hostsOf(c.login?.uris),
        folderId: c.folderId, organizationId: c.organizationId, collectionIds: c.collectionIds,
        favorite: c.favorite, deleted: !!c.deletedDate, hasTotp: !!c.login?.totp, revised: c.revisionDate,
        reprompt: c.reprompt === 1, failed: !!c.decryptError,
      })),
      folders: v.folders.map((f) => ({ id: f.id, name: f.name })),
      collections: v.collections.map((c) => ({ id: c.id, organizationId: c.organizationId, name: c.name })),
      orgs: v.orgs,
      syncedAt: v.syncedAt,
    };
  }

  async getCipher(id: string): Promise<CipherView | undefined> {
    return (await this.getVault()).ciphers.find((c) => c.id === id);
  }


  // ---------- writes ----------
  /** Apply a change to the encrypted cache and tell every open surface to reload. */
  private commit(mutate: (w: WireSync) => void) {
    return this.withVault(async () => {
    const wire = await getLocal('sync');
    if (!wire) throw new Error('No synced vault');
    mutate(wire);
    await setLocal('sync', wire);
    this.invalidateView();
    await setSession({ vaultVersion: ((await getSession('vaultVersion')) ?? 0) + 1 });
    });
  }

  private async userId(wire: WireSync): Promise<string> {
    return (await getLocal('account'))?.userId ?? wire.profile.id;
  }

  async saveCipher(input: CipherInput, opts?: { fido2?: Fido2View[] }): Promise<string> {
    await this.restore();
    await loadSdk();
    const wire = await getLocal('sync');
    if (!wire) throw new Error('No synced vault');
    const ring = await this.keyRing(wire);
    const existingWire = input.id ? wire.ciphers.find((c) => c.id === input.id) : undefined;
    if (input.id && !existingWire) throw new Error('Item not found');
    const prev = existingWire ? decryptCipher(existingWire, ring) : undefined;
    if (prev?.decryptError) throw new Error('This item could not be decrypted, so it cannot be edited');
    const now = new Date().toISOString();

    const history = [...(prev?.passwordHistory ?? [])];
    if (prev?.login && input.login && prev.login.password && prev.login.password !== input.login.password) {
      history.unshift({ password: prev.login.password, lastUsedDate: now });
    }
    const view: CipherView = {
      id: input.id ?? '',
      organizationId: prev ? prev.organizationId : input.organizationId,
      folderId: input.folderId,
      collectionIds: prev ? prev.collectionIds : input.collectionIds,
      type: prev ? prev.type : input.type,
      name: input.name,
      notes: input.notes,
      favorite: input.favorite,
      reprompt: input.reprompt,
      edit: true,
      viewPassword: true,
      revisionDate: prev?.revisionDate ?? now,
      creationDate: prev?.creationDate ?? now,
      deletedDate: prev?.deletedDate ?? null,
      fields: input.fields.map((f) => ({ ...f })),
      passwordHistory: history.slice(0, 5),
      attachments: prev?.attachments ?? [],
      ...(input.login && {
        login: {
          ...input.login,
          uris: input.login.uris.filter((u) => u.uri.trim()),
          passwordRevisionDate: prev?.login && prev.login.password === input.login.password ? prev.login.passwordRevisionDate : now,
          autofillOnPageLoad: prev?.login?.autofillOnPageLoad ?? null,
          fido2Credentials: opts?.fido2 ?? prev?.login?.fido2Credentials ?? [],
        },
      }),
      ...(input.card && { card: input.card }),
      ...(input.identity && { identity: input.identity }),
      ...(prev?.sshKey && { sshKey: prev.sshKey }),
    };
    const body = await encryptCipher(view, ring, existingWire, await this.userId(wire));
    let saved: WireCipher;
    if (existingWire) {
      saved = await this.request<WireCipher>('PUT', `/ciphers/${existingWire.id}`, { ...body, lastKnownRevisionDate: existingWire.revisionDate });
    } else {
      (body as { id: string | null }).id = null;
      saved = view.organizationId
        ? await this.request<WireCipher>('POST', '/ciphers/create', { cipher: body, collectionIds: view.collectionIds })
        : await this.request<WireCipher>('POST', '/ciphers', body);
    }
    await this.commit((w) => {
      const i = w.ciphers.findIndex((c) => c.id === saved.id);
      if (i >= 0) w.ciphers[i] = saved; else w.ciphers.push(saved);
    });
    return saved.id;
  }

  // ---------- attachments ----------
  static readonly MAX_ATTACHMENT = 25 * 1024 * 1024;

  async addAttachment(id: string, fileName: string, data: Uint8Array): Promise<void> {
    await this.restore();
    await loadSdk();
    if (data.length > SessionManager.MAX_ATTACHMENT) throw new Error('Attachments are limited to 25 MB');
    const { wire, cipher } = await this.existing(id);
    if (cipher.deletedDate) throw new Error('Restore this item before adding files');
    const ring = await this.keyRing(wire);
    const parent = itemKey(ring, cipher);
    const attKey = newCipherKey();
    const encData = encryptFileData(data, attKey);
    const meta = await this.request<{ attachmentId: string; url: string; fileUploadType: number }>('POST', `/ciphers/${id}/attachment/v2`, {
      key: wrapKey(attKey, parent),
      fileName: encryptString(fileName, parent),
      fileSize: encData.length,
      adminRequest: false,
      lastKnownRevisionDate: cipher.revisionDate,
    });
    if (meta.fileUploadType !== 0) throw new Error('This server stores attachments in a way Vaulty does not support');
    const { account } = { account: (await getLocal('account'))! };
    const base = meta.url.startsWith('http') ? meta.url : `${account.serverUrl}/api${meta.url}`;
    const up = await this.rawFetch(base, {
      method: 'POST',
      form: () => {
        const f = new FormData();
        f.append('data', new Blob([encData as BlobPart], { type: 'application/octet-stream' }), encryptString(fileName, parent));
        return f;
      },
    });
    if (!up.ok) {
      await this.request('DELETE', `/ciphers/${id}/attachment/${meta.attachmentId}`).catch(() => {});
      throw new Error(`Upload failed (${up.status})`);
    }
    await this.refreshCipher(id);
  }

  async getAttachment(id: string, attachmentId: string): Promise<{ name: string; data: Uint8Array }> {
    await this.restore();
    await loadSdk();
    const { wire, cipher } = await this.existing(id);
    const att = cipher.attachments?.find((a) => a.id === attachmentId);
    if (!att) throw new Error('Attachment not found');
    const ring = await this.keyRing(wire);
    const parent = itemKey(ring, cipher);
    const info = await this.request<{ url: string }>('GET', `/ciphers/${id}/attachment/${attachmentId}`);
    const account = (await getLocal('account'))!;
    const target = new URL(info.url, account.serverUrl + '/');
    // The download link is signed by the server; never send our bearer token to a different origin.
    const same = target.origin === new URL(account.serverUrl).origin;
    const res = await this.rawFetch(target.toString(), { method: 'GET' }, same);
    if (!res.ok) throw new Error(`Download failed (${res.status})`);
    const enc = new Uint8Array(await res.arrayBuffer());
    const key = att.key ? unwrapKey(att.key, parent) : parent;
    const name = att.fileName ? decryptString(att.fileName, parent) : 'attachment';
    return { name, data: decryptFileData(enc, key) };
  }

  async deleteAttachment(id: string, attachmentId: string): Promise<void> {
    await this.restore();
    await this.existing(id);
    await this.request('DELETE', `/ciphers/${id}/attachment/${attachmentId}`);
    await this.refreshCipher(id);
  }

  private async refreshCipher(id: string) {
    const saved = await this.request<WireCipher>('GET', `/ciphers/${id}`);
    await this.commit((w) => {
      const i = w.ciphers.findIndex((c) => c.id === id);
      if (i >= 0) w.ciphers[i] = saved;
    });
  }

  private async existing(id: string): Promise<{ wire: WireSync; cipher: WireCipher }> {
    const wire = await getLocal('sync');
    const cipher = wire?.ciphers.find((c) => c.id === id);
    if (!wire || !cipher) throw new Error('Item not found');
    return { wire, cipher };
  }

  async deleteCipher(id: string, permanent: boolean) {
    await this.restore();
    await this.existing(id);
    if (permanent) {
      await this.request('DELETE', `/ciphers/${id}`);
      await this.commit((w) => { w.ciphers = w.ciphers.filter((c) => c.id !== id); });
    } else {
      await this.request('PUT', `/ciphers/${id}/delete`);
      await this.commit((w) => {
        const c = w.ciphers.find((x) => x.id === id);
        if (c) c.deletedDate = new Date().toISOString();
      });
    }
  }

  async restoreCipher(id: string) {
    await this.restore();
    await this.existing(id);
    const saved = await this.request<WireCipher>('PUT', `/ciphers/${id}/restore`);
    await this.commit((w) => {
      const i = w.ciphers.findIndex((c) => c.id === id);
      if (i >= 0) w.ciphers[i] = saved;
    });
  }

  async bulk(op: 'move' | 'trash' | 'restore' | 'delete', ids: string[], folderId: string | null) {
    await this.restore();
    const known = new Set(((await getLocal('sync'))?.ciphers ?? []).map((c) => c.id));
    if (!ids.every((id) => known.has(id))) throw new Error('Some items no longer exist. Sync and try again.');
    if (op === 'move') await this.request('PUT', '/ciphers/move', { ids, folderId });
    else if (op === 'trash') await this.request('PUT', '/ciphers/delete', { ids });
    else if (op === 'restore') await this.request('PUT', '/ciphers/restore', { ids });
    else await this.request('DELETE', '/ciphers', { ids });
    // The server gives moved and restored items a new revision date, which later edits have to send back.
    await this.sync();
  }

  /** Favorite only flips a plain flag, so the encrypted item is sent back untouched. */
  async setFavorite(id: string, favorite: boolean) {
    await this.restore();
    const { wire, cipher } = await this.existing(id);
    const saved = await this.request<WireCipher>('PUT', `/ciphers/${id}`, {
      ...cipher, favorite, encryptedFor: await this.userId(wire), lastKnownRevisionDate: cipher.revisionDate,
    });
    await this.commit((w) => {
      const i = w.ciphers.findIndex((c) => c.id === id);
      if (i >= 0) w.ciphers[i] = saved;
    });
  }

  /** Remembers when an item was last filled or copied from, for the Recent section. */
  async recordUse(id: string): Promise<void> {
    if (!(await this.getCipher(id))) return;
    await this.withVault(async () => {
      const usage = { ...((await getLocal('usage')) ?? {}), [id]: Date.now() };
      await setLocal('usage', Object.fromEntries(Object.entries(usage).sort((a, b) => b[1] - a[1]).slice(0, 200)));
    });
  }

  async uriRepairCount(): Promise<number> {
    return ((await getLocal('sync'))?.ciphers ?? []).filter((c) => needsUriRepair(c) && c.edit !== false && !c.deletedDate).length;
  }

  /** Earlier Vaulty versions saved websites without the checksum other Bitwarden clients require. */
  async repairUris(): Promise<{ repaired: number; failed: number }> {
    await this.sync();
    await loadSdk();
    const wire = await getLocal('sync');
    if (!wire) throw new Error('No synced vault');
    const ring = await this.keyRing(wire);
    const encryptedFor = await this.userId(wire);
    let repaired = 0, failed = 0;
    for (const c of wire.ciphers.filter((x) => needsUriRepair(x) && x.edit !== false && !x.deletedDate)) {
      try {
        const saved = await this.request<WireCipher>('PUT', `/ciphers/${c.id}`, { ...(await repairUris(c, ring)), encryptedFor, lastKnownRevisionDate: c.revisionDate });
        await this.commit((w) => {
          const i = w.ciphers.findIndex((x) => x.id === saved.id);
          if (i >= 0) w.ciphers[i] = saved;
        });
        repaired++;
      } catch { failed++; }
    }
    return { repaired, failed };
  }

  async saveFolder(id: string | null, name: string): Promise<string> {
    await this.restore();
    await loadSdk();
    if (!this.userKey) throw new Error('Vault is locked');
    const enc = encryptString(name, this.userKey);
    const saved = id
      ? await this.request<{ id: string; name: string; revisionDate: string }>('PUT', `/folders/${id}`, { name: enc })
      : await this.request<{ id: string; name: string; revisionDate: string }>('POST', '/folders', { name: enc });
    await this.commit((w) => {
      const i = w.folders.findIndex((f) => f.id === saved.id);
      if (i >= 0) w.folders[i] = saved; else w.folders.push(saved);
    });
    return saved.id;
  }

  async deleteFolder(id: string) {
    await this.restore();
    await this.request('DELETE', `/folders/${id}`);
    await this.commit((w) => {
      w.folders = w.folders.filter((f) => f.id !== id);
      for (const c of w.ciphers) if (c.folderId === id) c.folderId = null;
    });
  }

  async totp(id: string): Promise<TotpInfo> {
    await loadSdk();
    const c = await this.getCipher(id);
    const key = c?.login?.totp;
    if (!key) throw new Error('No authenticator key on this item');
    const now = Date.now();
    const r = generateTotp(key, now);
    return {
      code: r.code, period: r.period, steam: key.trim().toLowerCase().startsWith('steam://'),
      expiresAt: (Math.floor(now / 1000 / r.period) + 1) * r.period * 1000,
    };
  }

  /** Create a login for `url`, or change the password of an existing one. Used by the in-page save prompt. */
  async upsertLogin(p: { id: string | null; url: string; username: string; password: string; name?: string }): Promise<string> {
    if (p.id) {
      const c = await this.getCipher(p.id);
      if (!c?.login) throw new Error('Item not found');
      return this.saveCipher({
        id: c.id, type: c.type, name: c.name, notes: c.notes, folderId: c.folderId, organizationId: c.organizationId,
        collectionIds: c.collectionIds, favorite: c.favorite, reprompt: c.reprompt,
        login: { username: c.login.username, password: p.password, totp: c.login.totp, uris: c.login.uris.map((u) => ({ uri: u.uri, match: u.match })) },
        fields: c.fields,
      });
    }
    const u = new URL(p.url);
    return this.saveCipher({
      id: null, type: 1, name: p.name ?? u.hostname.replace(/^www\./, ''), notes: '', folderId: null, organizationId: null, collectionIds: [],
      favorite: false, reprompt: 0, fields: [],
      login: { username: p.username, password: p.password, totp: '', uris: [{ uri: u.origin, match: null }] },
    });
  }

  /** Store a new passkey on an existing login, or on a new login for the site. Replaces a passkey for the same account on the same site. */
  async savePasskey(p: { cipherId: string | null; url: string; rpName: string; credential: Fido2View }): Promise<string> {
    const keep = (list: Fido2View[]) => [...list.filter((f) => !(f.rpId === p.credential.rpId && f.userHandle === p.credential.userHandle)), p.credential];
    if (p.cipherId) {
      const c = await this.getCipher(p.cipherId);
      if (!c?.login) throw new Error('Item not found');
      return this.saveCipher({
        id: c.id, type: c.type, name: c.name, notes: c.notes, folderId: c.folderId, organizationId: c.organizationId,
        collectionIds: c.collectionIds, favorite: c.favorite, reprompt: c.reprompt,
        login: { username: c.login.username, password: c.login.password, totp: c.login.totp, uris: c.login.uris.map((u) => ({ uri: u.uri, match: u.match })) },
        fields: c.fields,
      }, { fido2: keep(c.login.fido2Credentials) });
    }
    const u = new URL(p.url);
    return this.saveCipher({
      id: null, type: 1, name: p.rpName || u.hostname.replace(/^www\./, ''), notes: '', folderId: null, organizationId: null, collectionIds: [],
      favorite: false, reprompt: 0, fields: [],
      login: { username: p.credential.userName, password: '', totp: '', uris: [{ uri: u.origin, match: null }] },
    }, { fido2: [p.credential] });
  }

  /** Per-login strength, reuse and (opt-in) breach data. Passwords stay in this worker; only scores leave it. */
  async cachedHealth(): Promise<HealthData | null> {
    return (await this.status()) === 'unlocked' ? (await getSession('health'))?.data ?? null : null;
  }

  async health(checkExposed: boolean): Promise<HealthData> {
    await loadSdk();
    const epoch = this.epoch;
    const version = (await getSession('vaultVersion')) ?? 0;
    const cached = await getSession('health');
    if (cached && cached.version === version && cached.data.checkedExposed === checkExposed && (await this.status()) === 'unlocked') return cached.data;
    const logins = (await this.getVault()).ciphers.filter((c) => c.type === 1 && !c.deletedDate && c.login?.password);
    const risks = await assessRisk(logins.map((c) => ({ id: c.id, password: c.login!.password, username: c.login!.username })), checkExposed);
    const byId = new Map(risks.map((r) => [r.id, r]));
    const owners = new Map<string, string[]>();
    for (const c of logins) owners.set(c.login!.password, [...(owners.get(c.login!.password) ?? []), c.id]);
    const nameOf = new Map(logins.map((c) => [c.id, c.name]));
    const data: HealthData = {
      checkedExposed: checkExposed,
      checkedAt: Date.now(),
      items: logins.map((c) => {
        const r = byId.get(c.id);
        const other = owners.get(c.login!.password)!.find((x) => x !== c.id);
        return {
          id: c.id, name: c.name, hosts: hostsOf(c.login!.uris), username: c.login!.username ?? '',
          strength: r?.strength ?? 0, reuse: r?.reuse ?? 1, reusedWith: other ? nameOf.get(other) ?? null : null,
          exposed: r?.exposed ?? null, hasTotp: !!c.login!.totp,
        };
      }),
    };
    this.assertEpoch(epoch);
    await setSession({ health: { version, data } });
    return data;
  }

  /** zxcvbn score 0-4 for a stored login or for a candidate password. */
  async strength(id?: string, password?: string): Promise<number> {
    await loadSdk();
    let pw = password ?? '';
    let username: string | undefined;
    if (id) {
      const c = await this.getCipher(id);
      pw = c?.login?.password ?? '';
      username = c?.login?.username;
    }
    if (!pw) return 0;
    return (await assessRisk([{ id: id ?? '00000000-0000-0000-0000-000000000000', password: pw, username }], false))[0]?.strength ?? 0;
  }

  /** For tests/diagnostics only: never exposes secrets. */
  async summary() {
    const v = await this.getVault();
    return { ciphers: v.ciphers.length, folders: v.folders.length, collections: v.collections.length, failed: v.ciphers.filter((c) => c.decryptError).length };
  }
}

export const session = new SessionManager();
