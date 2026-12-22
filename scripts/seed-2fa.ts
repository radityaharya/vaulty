// Seeds a SECOND throwaway Vaultwarden (container vw-tf on :8081) with an account that has several 2FA methods,
// so the login UI for YubiKey / email / WebAuthn can be exercised for real.
//   docker run -d --name vw-tf --network host -v /tmp/vaulty/vw-tf-data:/data -e ROCKET_PORT=8081 -e DOMAIN=https://localhost:8081 \
//     -e SIGNUPS_ALLOWED=true -e LOGIN_RATELIMIT_SECONDS=1 -e LOGIN_RATELIMIT_MAX_BURST=1000 -e UNAUTHENTICATED_RATELIMIT_SECONDS=1 -e UNAUTHENTICATED_RATELIMIT_MAX_BURST=1000 -e YUBICO_CLIENT_ID=12345 \
//     -e YUBICO_SECRET_KEY=c2VjcmV0c2VjcmV0c2VjcmV0c2U= -e YUBICO_SERVER=http://localhost:9300/wsapi/2.0/verify \
//     -e SMTP_HOST=localhost -e SMTP_PORT=2525 -e SMTP_SECURITY=off -e SMTP_FROM=vw@vaulty.local vaultwarden/server:1.38.0
// Needs scripts/mocks.ts (TLS mock Yubico on :9300, SMTP sink on :2525) and a self-signed cert trusted via SSL_CERT_FILE; see scripts/e2e-twofactor.ts.
import { PureCrypto } from '../packages/core/node_modules/@bitwarden/sdk-internal';
import { writeFileSync } from 'node:fs';
import { pbkdf2Sync } from 'node:crypto';

const SERVER = 'https://localhost:8081';
const EMAIL = 'tf@vaulty.local';
const PASSWORD = 'two factor test password 7';
const ITER = 600_000;
const H = { 'Bitwarden-Client-Name': 'browser', 'Bitwarden-Client-Version': '2026.10.1', 'Device-Type': '2' };
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
const kdf = { pBKDF2: { iterations: ITER } };
const masterKey = PureCrypto.derive_kdf_material(new TextEncoder().encode(PASSWORD), new TextEncoder().encode(EMAIL), kdf);
const hash = pbkdf2Sync(Buffer.from(masterKey), PASSWORD, 1, 32, 'sha256').toString('base64');

async function post(path: string, body: unknown, headers: Record<string, string> = {}, form = false, method = 'POST') {
  const res = await fetch(SERVER + path, {
    tls: { rejectUnauthorized: false },
    method, headers: { ...H, ...headers, 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json', Accept: 'application/json' },
    body: form ? new URLSearchParams(body as Record<string, string>).toString() : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* plain */ }
  return { status: res.status, json, text };
}
const login = () => post('/identity/connect/token', {
  grant_type: 'password', client_id: 'browser', scope: 'api offline_access', username: EMAIL, password: hash,
  deviceIdentifier: '22222222-2222-4222-8222-222222222222', deviceName: 'seed', deviceType: '2',
}, {}, true);

const userKey = PureCrypto.make_user_key_aes256_cbc_hmac();
const encUserKey = PureCrypto.encrypt_user_key_with_master_password(userKey, PASSWORD, EMAIL, kdf);
const priv = PureCrypto.make_public_key_encryption_private_key(0);
const pub = PureCrypto.derive_public_key_encryption_public_key(priv);
const encPriv = PureCrypto.symmetric_encrypt_bytes(priv, userKey);
const tok = await post('/identity/accounts/register/send-verification-email', { email: EMAIL, name: 'TF' });
const reg = await post('/identity/accounts/register/finish', {
  email: EMAIL, emailVerificationToken: (tok.json ?? tok.text).toString().replace(/^"|"$/g, ''),
  masterPasswordHash: hash, key: encUserKey, kdf: 0, kdfIterations: ITER, keys: { encryptedPrivateKey: encPriv, publicKey: b64(pub) },
});
console.log('register', reg.status);
const r = await login();
const auth = { Authorization: `Bearer ${r.json.access_token}` };
writeFileSync(new URL('./.seed-2fa.json', import.meta.url), JSON.stringify({ server: SERVER, email: EMAIL, password: PASSWORD }, null, 2));
console.log('logged in', r.status, '(2FA methods are enabled by scripts/e2e-twofactor.ts, which owns the virtual authenticator)');
void auth;
