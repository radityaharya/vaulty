import { ApiClient, ApiError, InvalidGrantError, TwoFactorRequiredError, TwoFactorProvider, type TwoFactorInput } from '@vaulty/core/api/client';
import { loadSdk } from '@vaulty/core/sdk/wasm';
import { decryptOrgKey, decryptPrivateKey, deriveMasterKey, newGuid, normalizeEmail, serverAuthHash, unlockUserKey, type KdfConfig } from '@vaulty/core/crypto';
import { fromB64, toB64, fromUtf8 } from '@vaulty/core/b64';
import { decryptCipher, encryptCipher, type KeyRing } from '@vaulty/core/vault/codec';
import { encryptString, encryptFileData, decryptFileData, newCipherKey, unwrapKey, wrapKey } from '@vaulty/core/crypto';
import { itemKey } from '@vaulty/core/vault/codec';
import { generateTotp } from '@vaulty/core/totp';
import { duoToken, webauthnToken } from './twofactor';
import { decryptString } from '@vaulty/core/crypto';
import { assessRisk } from '@vaulty/core/risk';
import type { CipherInput, HealthData, ListData, TotpInfo } from '@/lib/messages';
import type { CipherView, Fido2View, VaultView, WireCipher, WireSync } from '@vaulty/core/vault/types';
import {
  getLocal, getSession, getSettings, removeLocal, removeSession, setLocal, setSession, type Account,
} from '@/lib/storage';

export type Status = 'loggedOut' | 'locked' | 'unlocked';

export type LoginResult =
  | { ok: true }
  | { ok: false; twoFactor: { providers: number[]; data: Record<string, any> } };

interface PendingLogin {
  email: string; password: string; authHash: string; kdf: KdfConfig; serverUrl: string; deviceId: string;
  providerData?: Record<string, any>;
}

const LOCK_ALARM = 'vaulty-lock';

class SessionManager {
  private userKey: Uint8Array | null = null;
  private accessToken: string | null = null;
  private accessExpiresAt = 0;
  private ring: KeyRing | null = null;
  private view: VaultView | null = null;
  private pending: PendingLogin | null = null;
  private refreshing: Promise<void> | null = null;

  // ---------- status ----------
  async status(): Promise<Status> {
    const account = await getLocal('account');
    if (!account) return 'loggedOut';
    if (this.userKey || (await getSession('userKey'))) return 'unlocked';
    return 'locked';
  }

  private async publish(status: Status) {
    const v = ((await getSession('vaultVersion')) ?? 0) + 1;
    await setSession({ status, vaultVersion: v });
  }

  /** Restore the in-memory key from storage.session after the service worker restarted. */
  async restore(): Promise<void> {
    if (this.userKey) return;
    const [k, at, exp] = await Promise.all([getSession('userKey'), getSession('accessToken'), getSession('accessExpiresAt')]);
    if (k) {
      await loadSdk();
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
        return { ok: false, twoFactor: { providers: e.providers, data: e.providerData } };
      }
      if (!(e instanceof ApiError) || e instanceof InvalidGrantError) this.pending = null;
      throw e;
    }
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

  private async setUnlocked(userKey: Uint8Array, accessToken: string, expiresIn: number) {
    this.userKey = userKey;
    this.accessToken = accessToken;
    this.accessExpiresAt = Date.now() + (expiresIn - 60) * 1000;
    await setSession({ userKey: toB64(userKey), accessToken, accessExpiresAt: this.accessExpiresAt });
    this.ring = null;
    this.view = null;
    await this.publish('unlocked');
    await this.scheduleLock();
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
    this.userKey = userKey;
    await setSession({ userKey: toB64(userKey) });
    this.ring = null;
    this.view = null;
    await this.publish('unlocked');
    await this.scheduleLock();
    // refresh tokens + data in the background; the vault is usable from cache immediately
    this.sync().catch(() => {});
  }

  async lock(): Promise<void> {
    this.userKey = null;
    this.accessToken = null;
    this.ring = null;
    this.view = null;
    await removeSession('userKey', 'accessToken', 'accessExpiresAt', 'pending');
    await chrome.alarms.clear(LOCK_ALARM);
    if (await getLocal('account')) await this.publish('locked');
  }

  async logout(): Promise<void> {
    this.pending = null;
    await this.lock();
    // keep deviceId + settings; drop account, cache
    await removeLocal('account', 'sync', 'syncedAt');
    await this.publish('loggedOut');
  }

  // ---------- locking ----------
  async scheduleLock() {
    const { lockTimeoutMin } = await getSettings();
    await chrome.alarms.clear(LOCK_ALARM);
    if (lockTimeoutMin > 0) await chrome.alarms.create(LOCK_ALARM, { delayInMinutes: lockTimeoutMin });
  }

  async onAlarm(name: string) {
    if (name === LOCK_ALARM) await this.lock();
  }

  /** Called on user activity so the timeout counts idle time in the vault. */
  async touch() {
    if (this.userKey || (await getSession('userKey'))) await this.scheduleLock();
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
    this.refreshing ??= (async () => {
      try {
        const t = await api.refresh(account.refreshToken);
        this.accessToken = t.accessToken;
        this.accessExpiresAt = Date.now() + (t.expiresIn - 60) * 1000;
        await setSession({ accessToken: this.accessToken, accessExpiresAt: this.accessExpiresAt });
        if (t.refreshToken && t.refreshToken !== account.refreshToken) {
          await setLocal('account', { ...account, refreshToken: t.refreshToken });
        }
      } catch (e) {
        if (e instanceof InvalidGrantError) await this.logout();
        throw e;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  async request<T = any>(method: string, path: string, body?: unknown): Promise<T> {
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
  async sync(): Promise<void> {
    await this.restore();
    const wire = await this.request<WireSync>('GET', '/sync?excludeDomains=true');
    await setLocal('sync', wire);
    await setLocal('syncedAt', Date.now());
    this.ring = null;
    this.view = null;
    await setSession({ syncedAt: Date.now(), vaultVersion: ((await getSession('vaultVersion')) ?? 0) + 1 });
  }

  private async keyRing(wire: WireSync): Promise<KeyRing> {
    if (this.ring) return this.ring;
    await this.restore();
    if (!this.userKey) throw new Error('Vault is locked');
    const orgKeys = new Map<string, Uint8Array>();
    const account = await getLocal('account');
    const encPriv = wire.profile?.privateKey ?? account?.encPrivateKey ?? null;
    if (encPriv && wire.profile?.organizations?.length) {
      const priv = decryptPrivateKey(encPriv, this.userKey);
      for (const o of wire.profile.organizations) {
        if (!o.key) continue;
        try { orgKeys.set(o.id, decryptOrgKey(o.key, priv)); } catch { /* skip org we can't open */ }
      }
    }
    this.ring = { userKey: this.userKey, orgKeys };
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
    const wire = await getLocal('sync');
    if (!wire) throw new Error('No synced vault');
    const ring = await this.keyRing(wire);
    const key = ring.userKey;
    const safe = (enc: string | null, k: Uint8Array) => { try { return enc ? decryptString(enc, k) : ''; } catch { return '[decryption failed]'; } };
    this.view = {
      ciphers: wire.ciphers.map((c) => decryptCipher(c, ring)),
      folders: wire.folders.map((f) => ({ id: f.id, name: safe(f.name, key), revisionDate: f.revisionDate })),
      collections: wire.collections.map((c) => ({
        id: c.id, organizationId: c.organizationId, readOnly: !!c.readOnly,
        name: safe(c.name, ring.orgKeys.get(c.organizationId) ?? key),
      })),
      orgs: wire.profile.organizations.map((o) => ({ id: o.id, name: o.name })),
      syncedAt: (await getLocal('syncedAt')) ?? 0,
    };
    return this.view;
  }

  invalidateView() { this.view = null; }

  async getList(): Promise<ListData> {
    const v = await this.getVault();
    const hostOf = (u: string) => { try { return new URL(u.includes('://') ? u : `https://${u}`).hostname; } catch { return ''; } };
    return {
      items: v.ciphers.map((c) => ({
        id: c.id, type: c.type, name: c.name, username: c.login?.username ?? '',
        hosts: (c.login?.uris ?? []).map((u) => hostOf(u.uri)).filter(Boolean),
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
  private async commit(mutate: (w: WireSync) => void) {
    const wire = await getLocal('sync');
    if (!wire) throw new Error('No synced vault');
    mutate(wire);
    await setLocal('sync', wire);
    this.view = null;
    await setSession({ vaultVersion: ((await getSession('vaultVersion')) ?? 0) + 1 });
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
    const body = encryptCipher(view, ring, existingWire, await this.userId(wire));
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
        fields: c.fields.map((f) => ({ name: f.name, value: f.value, type: f.type })),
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
        fields: c.fields.map((f) => ({ name: f.name, value: f.value, type: f.type })),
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
  async health(checkExposed: boolean): Promise<HealthData> {
    await loadSdk();
    const logins = (await this.getVault()).ciphers.filter((c) => c.type === 1 && !c.deletedDate && c.login?.password);
    const risks = await assessRisk(logins.map((c) => ({ id: c.id, password: c.login!.password, username: c.login!.username })), checkExposed);
    const byId = new Map(risks.map((r) => [r.id, r]));
    const owners = new Map<string, string[]>();
    for (const c of logins) owners.set(c.login!.password, [...(owners.get(c.login!.password) ?? []), c.id]);
    const nameOf = new Map(logins.map((c) => [c.id, c.name]));
    return {
      checkedExposed: checkExposed,
      checkedAt: Date.now(),
      items: logins.map((c) => {
        const r = byId.get(c.id);
        const other = owners.get(c.login!.password)!.find((x) => x !== c.id);
        return {
          id: c.id, name: c.name, username: c.login!.username ?? '',
          strength: r?.strength ?? 0, reuse: r?.reuse ?? 1, reusedWith: other ? nameOf.get(other) ?? null : null,
          exposed: r?.exposed ?? null, hasTotp: !!c.login!.totp,
        };
      }),
    };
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
    return (await assessRisk([{ id: id ?? 'candidate', password: pw, username }], false))[0]?.strength ?? 0;
  }

  /** For tests/diagnostics only: never exposes secrets. */
  async summary() {
    const v = await this.getVault();
    return { ciphers: v.ciphers.length, folders: v.folders.length, collections: v.collections.length, failed: v.ciphers.filter((c) => c.decryptError).length };
  }
}

export const session = new SessionManager();
export { fromUtf8 };
