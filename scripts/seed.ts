// Seeds a throwaway local Vaultwarden (docker) with a test account + TOTP 2FA.
// Usage: bun scripts/seed.ts [serverUrl]
// Credentials are for the disposable local test container only.
import { PureCrypto } from '../packages/core/node_modules/@bitwarden/sdk-internal';
import { writeFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';

const SERVER = process.argv[2] ?? 'http://localhost:8080';
const EMAIL = 'test@vaulty.local';
const PASSWORD = 'correct horse battery staple 42';
const ITER = 600_000;
const HEADERS = {
  'Bitwarden-Client-Name': 'browser',
  'Bitwarden-Client-Version': '2026.10.1',
};

const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
const enc = new TextEncoder();
const kdf = { pBKDF2: { iterations: ITER } };

const masterKey = PureCrypto.derive_kdf_material(enc.encode(PASSWORD), enc.encode(EMAIL), kdf);
const { pbkdf2Sync } = await import('node:crypto');
const hash = pbkdf2Sync(Buffer.from(masterKey), PASSWORD, 1, 32, 'sha256').toString('base64');

async function post(path: string, body: unknown, headers: Record<string, string> = {}, form = false) {
  const res = await fetch(SERVER + path, {
    method: 'POST',
    headers: { ...HEADERS, ...headers, 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json', Accept: 'application/json' },
    body: form ? new URLSearchParams(body as Record<string, string>).toString() : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* plain text */ }
  return { status: res.status, json, text };
}

async function login(extra: Record<string, string> = {}) {
  return post('/identity/connect/token', {
    grant_type: 'password', client_id: 'browser', scope: 'api offline_access',
    username: EMAIL, password: hash,
    deviceIdentifier: '11111111-1111-4111-8111-111111111111', deviceName: 'seed', deviceType: '2',
    ...extra,
  }, {}, true);
}

let r = await login();
if (r.status !== 200 && !r.json?.TwoFactorProviders) {
  const userKey = PureCrypto.make_user_key_aes256_cbc_hmac();
  const encUserKey = PureCrypto.encrypt_user_key_with_master_password(userKey, PASSWORD, EMAIL, kdf);
  const priv = PureCrypto.make_public_key_encryption_private_key(0);
  const pub = PureCrypto.derive_public_key_encryption_public_key(priv);
  const encPriv = PureCrypto.symmetric_encrypt_bytes(priv, userKey);

  const tok = await post('/identity/accounts/register/send-verification-email', { email: EMAIL, name: 'Test' });
  const emailVerificationToken = (tok.json ?? tok.text).toString().replace(/^"|"$/g, '');
  const reg = await post('/identity/accounts/register/finish', {
    email: EMAIL, emailVerificationToken,
    masterPasswordHash: hash, key: encUserKey,
    kdf: 0, kdfIterations: ITER,
    keys: { encryptedPrivateKey: encPriv, publicKey: b64(pub) },
  });
  console.log('register', reg.status, reg.text.slice(0, 200));
  r = await login();
}

if (r.json?.TwoFactorProviders) {
  console.log('2FA already enabled; read secret from scripts/.seed.json');
} else {
  console.log('login', r.status);
  const access = r.json.access_token as string;
  const auth = { Authorization: `Bearer ${access}` };
  const g = await post('/api/two-factor/get-authenticator', { masterPasswordHash: hash }, auth);
  const key = g.json.authenticator.key as string;
  const uvt = g.json.userVerificationToken as string;
  const b32 = (s: string) => {
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = ''; for (const c of s.toUpperCase()) bits += A.indexOf(c).toString(2).padStart(5, '0');
    const out: number[] = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out);
  };
  const code = (secret: string) => {
    const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
    const h = createHmac('sha1', b32(secret)).update(c).digest(); const o = h[19]! & 15;
    return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
  };
  const act = await fetch(SERVER + '/api/two-factor/authenticator', {
    method: 'PUT',
    headers: { ...HEADERS, ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, token: code(key), userVerificationToken: uvt }),
  });
  console.log('enable totp', act.status, (await act.text()).slice(0, 120));
  writeFileSync(new URL('./.seed.json', import.meta.url), JSON.stringify({ server: SERVER, email: EMAIL, password: PASSWORD, totpSecret: key }, null, 2));
  console.log('wrote scripts/.seed.json (gitignored)');
}
