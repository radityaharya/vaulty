// A throwaway account on the local test server, with direct API access for preparing vault data.
import { PureCrypto } from '../packages/core/node_modules/@bitwarden/sdk-internal';
import { ApiClient } from '../packages/core/src/api/client';
import { deriveMasterKey, serverAuthHash, unlockUserKey } from '../packages/core/src/crypto';
import { encryptCipher } from '../packages/core/src/vault/codec';
import { configureSdk, loadSdk } from '../packages/core/src/sdk/wasm';

export const SERVER = 'http://localhost:8080';
export const PASSWORD = 'throwaway-test-passphrase-1';
const kdf = { type: 0 as const, iterations: 600_000 };

export async function account(email: string) {
  configureSdk({ baseUrl: 'file://' + new URL('../apps/extension/public', import.meta.url).pathname });
  await loadSdk();
  const api = new ApiClient(SERVER);
  const authHash = await serverAuthHash(deriveMasterKey(PASSWORD, email, kdf), PASSWORD);
  const login = () => api.passwordLogin({ email, authHash, deviceId: '44444444-4444-4444-8444-444444444444', deviceName: 'e2e' });
  let tok;
  try { tok = await login(); } catch {
    const userKey = PureCrypto.make_user_key_aes256_cbc_hmac();
    const priv = PureCrypto.make_public_key_encryption_private_key(0 as never);
    const post = async (path: string, body: unknown) => {
      const r = await fetch(SERVER + path, { method: 'POST', headers: ApiClient.headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
      const text = await r.text();
      if (!r.ok) throw new Error(`${path} ${r.status} ${text.slice(0, 200)}`);
      return text;
    };
    const token = await post('/identity/accounts/register/send-verification-email', { email, name: 'E2E' });
    await post('/identity/accounts/register/finish', {
      email, emailVerificationToken: token.replace(/^"|"$/g, ''), masterPasswordHash: authHash,
      key: PureCrypto.encrypt_user_key_with_master_password(userKey, PASSWORD, email, { pBKDF2: { iterations: kdf.iterations } }),
      kdf: 0, kdfIterations: kdf.iterations,
      keys: { encryptedPrivateKey: PureCrypto.symmetric_encrypt_bytes(priv, userKey), publicKey: Buffer.from(PureCrypto.derive_public_key_encryption_public_key(priv)).toString('base64') },
    });
    tok = await login();
  }
  const userKey = unlockUserKey(tok.raw?.UserDecryptionOptions?.MasterPasswordUnlock?.MasterKeyWrappedUserKey ?? tok.key!, PASSWORD, email, tok.kdf);
  const ring = { userKey, orgKeys: new Map<string, Uint8Array>() };
  const call = async (method: string, path: string, body?: unknown) => (await api.authed(tok.accessToken, method, path, body)).data as any;
  const sync = () => call('GET', '/sync?excludeDomains=true');
  const encrypt = async (v: Record<string, unknown>) => {
    const now = new Date().toISOString();
    const wire: any = await encryptCipher({
      id: '', organizationId: null, folderId: null, collectionIds: [], type: 1, name: '', notes: '', favorite: false, reprompt: 0, edit: true, viewPassword: true,
      revisionDate: now, creationDate: now, deletedDate: null, fields: [], passwordHistory: [], attachments: [], ...v,
    } as never, ring, undefined, (await sync()).profile.id);
    delete wire.id;
    return wire;
  };
  return {
    email, ring, call, sync, encrypt, privateKey: tok.privateKey,
    add: async (v: Record<string, unknown>, change?: (w: any) => void) => { const w = await encrypt(v); change?.(w); return call('POST', '/ciphers', w); },
    wipe: async () => { for (const c of (await sync()).ciphers) await call('DELETE', `/ciphers/${c.id}`); },
  };
}
export const login = (username: string, password: string, uri: string, totp = '') =>
  ({ username, password, totp, uris: [{ uri, match: null }], passwordRevisionDate: null, autofillOnPageLoad: null, fido2Credentials: [] });
