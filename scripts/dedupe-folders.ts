// One-off cleanup: delete duplicate empty folders left by failed seed runs.
import { readFileSync } from 'node:fs';
import { ApiClient, TwoFactorProvider } from '@vaulty/core/api/client';
import { decryptString, deriveMasterKey, serverAuthHash } from '@vaulty/core/crypto';
import { unlockUserKey } from '@vaulty/core/crypto';
import { totp } from './lib';
const seed = JSON.parse(readFileSync(new URL('./.seed.json', import.meta.url), 'utf8'));
const api = new ApiClient(seed.server);
const kdf = await api.prelogin(seed.email);
const hash = await serverAuthHash(deriveMasterKey(seed.password, seed.email, kdf), seed.password);
const tok = await api.passwordLogin({ email: seed.email, authHash: hash, deviceId: '33333333-3333-4333-8333-333333333333', deviceName: 'dedupe',
  twoFactor: { provider: TwoFactorProvider.Authenticator, token: totp(seed.totpSecret) } });
const uk = unlockUserKey(tok.raw?.UserDecryptionOptions?.MasterPasswordUnlock?.MasterKeyWrappedUserKey ?? tok.key!, seed.password, seed.email, tok.kdf);
const sync = (await api.authed(tok.accessToken, 'GET', '/sync?excludeDomains=true')).data as any;
const used = new Set(sync.ciphers.map((c: any) => c.folderId));
// Keep one folder per name, preferring the one that holds items; delete the rest.
const byName = new Map<string, any[]>();
for (const f of sync.folders) {
  const n = decryptString(f.name, uk);
  byName.set(n, [...(byName.get(n) ?? []), f]);
}
for (const [n, fs] of byName) {
  const keep = fs.find((f) => used.has(f.id)) ?? fs[0];
  for (const f of fs) if (f !== keep) { await api.authed(tok.accessToken, 'DELETE', `/folders/${f.id}`); console.log('deleted dup', n, f.id); }
}
