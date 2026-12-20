import { ApiClient, ApiError, InvalidGrantError, TwoFactorRequiredError, TwoFactorProvider, type TwoFactorInput } from '@vaulty/core/api/client';
import { loadSdk } from '@vaulty/core/sdk/wasm';
import { decryptOrgKey, decryptPrivateKey, deriveMasterKey, newGuid, normalizeEmail, serverAuthHash, unlockUserKey, type KdfConfig } from '@vaulty/core/crypto';
import { fromB64, toB64, fromUtf8 } from '@vaulty/core/b64';
import { decryptCipher, type KeyRing } from '@vaulty/core/vault/codec';
import { decryptString } from '@vaulty/core/crypto';
import type { ListData } from '@/lib/messages';
import type { CipherView, VaultView, WireSync } from '@vaulty/core/vault/types';
import {
  getLocal, getSession, getSettings, removeLocal, removeSession, setLocal, setSession, type Account,
} from '@/lib/storage';

export type Status = 'loggedOut' | 'locked' | 'unlocked';

export type LoginResult =
  | { ok: true }
  | { ok: false; twoFactor: { providers: number[]; data: Record<string, any> } };

interface PendingLogin {
  email: string; password: string; authHash: string; kdf: KdfConfig; serverUrl: string; deviceId: string;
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
      const existing = await getLocal('account');
      const deviceId = (await getLocal('deviceId')) ?? newGuid();
      await setLocal('deviceId', deviceId);
      const kdf = await api.prelogin(email);
      const masterKey = deriveMasterKey(password, email, kdf);
      const authHash = await serverAuthHash(masterKey, password);
      p = { email, password, authHash, kdf, serverUrl: settings.serverUrl, deviceId };
      // Use the remembered-device token when we have one for this account
      if (!twoFactor && existing && existing.email === email && existing.twoFactorToken) {
        twoFactor = { provider: TwoFactorProvider.Remember, token: existing.twoFactorToken };
      }
    }

    try {
      const tok = await api.passwordLogin({ email, authHash: p.authHash, deviceId: p.deviceId, deviceName: 'Chrome', twoFactor });
      const encUserKey: string | null =
        tok.raw?.UserDecryptionOptions?.MasterPasswordUnlock?.MasterKeyWrappedUserKey ?? tok.key;
      if (!encUserKey) throw new Error('Server did not return an encryption key');
      const userKey = unlockUserKey(encUserKey, p.password, email, tok.kdf);

      const prior = await getLocal('account');
      const account: Account = {
        userId: null, email, serverUrl: p.serverUrl, kdf: tok.kdf, encUserKey,
        encPrivateKey: tok.privateKey ?? tok.raw?.AccountKeys?.publicKeyEncryptionKeyPair?.wrappedPrivateKey ?? null,
        refreshToken: tok.refreshToken, deviceId: p.deviceId,
        twoFactorToken: tok.twoFactorToken ?? (prior?.email === email ? prior.twoFactorToken : null),
      };
      this.pending = null;
      await setLocal('account', account);
      await this.setUnlocked(userKey, tok.accessToken, tok.expiresIn);
      await this.sync();
      return { ok: true };
    } catch (e) {
      if (e instanceof TwoFactorRequiredError) {
        // A stale remember-token is rejected as "two factor required" again: drop it.
        if (twoFactor?.provider === TwoFactorProvider.Remember) {
          const acc = await getLocal('account');
          if (acc) await setLocal('account', { ...acc, twoFactorToken: null });
        }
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
    await removeSession('userKey', 'accessToken', 'accessExpiresAt');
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
        favorite: c.favorite, deleted: !!c.deletedDate, hasTotp: !!c.login?.totp,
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

  /** For tests/diagnostics only: never exposes secrets. */
  async summary() {
    const v = await this.getVault();
    return { ciphers: v.ciphers.length, folders: v.folders.length, collections: v.collections.length, failed: v.ciphers.filter((c) => c.decryptError).length };
  }
}

export const session = new SessionManager();
export { fromUtf8 };
