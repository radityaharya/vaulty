// Populates the local test account with encrypted items, using the app's own codec.
import { createHmac } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { ApiClient, TwoFactorProvider } from '@vaulty/core/api/client';
import { deriveMasterKey, serverAuthHash, unlockUserKey, encryptString } from '@vaulty/core/crypto';
import { encryptCipher } from '@vaulty/core/vault/codec';
import { CipherType, type CipherView } from '@vaulty/core/vault/types';

const seedPath = new URL('./.seed.json', import.meta.url);
const seed = JSON.parse(readFileSync(seedPath, 'utf8'));

function totp(secret: string, t = Date.now()) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret) bits += A.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(Array.from({ length: bits.length >> 3 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2)));
  const ctr = Buffer.alloc(8);
  ctr.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
  const h = createHmac('sha1', key).update(ctr).digest();
  const o = h[19]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

// seed.ts just spent the current window's code, and Vaultwarden refuses a code twice.
await new Promise((r) => setTimeout(r, 30000 - (Date.now() % 30000) + 1000));

const api = new ApiClient(seed.server);
const kdf = await api.prelogin(seed.email);
const mk = deriveMasterKey(seed.password, seed.email, kdf);
const authHash = await serverAuthHash(mk, seed.password);
const tok = await api.passwordLogin({
  email: seed.email, authHash, deviceId: '33333333-3333-4333-8333-333333333333', deviceName: 'seed-vault',
  twoFactor: { provider: TwoFactorProvider.Authenticator, token: totp(seed.totpSecret) },
});
const encUserKey = tok.raw?.UserDecryptionOptions?.MasterPasswordUnlock?.MasterKeyWrappedUserKey ?? tok.key!;
const userKey = unlockUserKey(encUserKey, seed.password, seed.email, tok.kdf);
const ring = { userKey, orgKeys: new Map<string, Uint8Array>() };

const existing = (await api.authed(tok.accessToken, 'GET', '/sync?excludeDomains=true')).data as any;
if (existing.ciphers.length) {
  console.log(`already seeded (${existing.ciphers.length} ciphers)`);
  process.exit(0);
}

import { decryptString } from '@vaulty/core/crypto';
const folderName = (f: any) => { try { return decryptString(f.name, userKey); } catch { return ''; } };
let folder: any = existing.folders.find((f: any) => folderName(f) === 'Work');
folder ??= (await api.authed(tok.accessToken, 'POST', '/folders', { name: encryptString('Work', userKey) })).data;

const base = (over: Partial<CipherView>): CipherView => ({
  id: '', organizationId: null, folderId: null, collectionIds: [], type: CipherType.Login, name: '', notes: '',
  favorite: false, reprompt: 0, edit: true, viewPassword: true, revisionDate: new Date().toISOString(),
  creationDate: new Date().toISOString(), deletedDate: null, fields: [], passwordHistory: [], ...over,
});
const login = (u: string, p: string, uris: string[], totpSecret = '') => ({
  username: u, password: p, totp: totpSecret, uris: uris.map((uri) => ({ uri, match: null })),
  passwordRevisionDate: null, autofillOnPageLoad: null, fido2Credentials: [],
});

const items: { view: CipherView; legacy?: boolean }[] = [
  { view: base({ name: 'GitHub', favorite: true, folderId: folder.id, notes: 'work account',
      login: login('octocat@example.com', 'hunter2-Gh!', ['https://github.com/login'], seed.totpSecret),
      fields: [{ name: 'recovery hint', value: 'blue', type: 0 }] }) },
  { view: base({ name: 'Legacy (no cipher key)', login: login('old@example.com', 'oldpass', ['https://example.com']) }), legacy: true },
  { view: base({ name: 'Example Shop', login: login('shopper', 'shop-pass-1', ['https://example.org/login']) }) },
  { view: base({ type: CipherType.SecureNote, name: 'Wi-Fi', notes: 'ssid: home\npass: correct-horse' }) },
  { view: base({ type: CipherType.Card, name: 'Visa', card: { cardholderName: 'Test User', brand: 'Visa', number: '4111111111111111', expMonth: '12', expYear: '2030', code: '123' } }) },
];

for (const { view, legacy } of items) {
  // legacy items are encrypted straight with the user key, exactly like older clients
  const wire: any = await encryptCipher(view, ring, legacy ? { key: null } : undefined, existing.profile.id);
  wire.id = null;
  try { await api.authed(tok.accessToken, 'POST', '/ciphers', wire); } catch (e: any) { console.log('cipher failed', view.name, e.status, JSON.stringify(e.body)); process.exit(1); }
}
console.log(`seeded folder + ${items.length} ciphers`);
