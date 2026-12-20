// Shared helpers for the 2FA e2e: talk to the vw-tf server directly (no extension) to enable second factors.
import { pbkdf2Sync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PureCrypto } from '../packages/core/node_modules/@bitwarden/sdk-internal';

export const tf = JSON.parse(readFileSync(new URL('./.seed-2fa.json', import.meta.url), 'utf8')) as { server: string; email: string; password: string };
const H = { 'Bitwarden-Client-Name': 'browser', 'Bitwarden-Client-Version': '2026.10.1', 'Device-Type': '2' };
const kdf = { pBKDF2: { iterations: 600_000 } };
const mk = PureCrypto.derive_kdf_material(new TextEncoder().encode(tf.password), new TextEncoder().encode(tf.email), kdf);
export const authHash = pbkdf2Sync(Buffer.from(mk), tf.password, 1, 32, 'sha256').toString('base64');

let token = '';
export async function adminLogin(extra: Record<string, string> = {}) {
  const r = await fetch(tf.server + '/identity/connect/token', {
    tls: { rejectUnauthorized: false },
    method: 'POST', headers: { ...H, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'password', client_id: 'browser', scope: 'api offline_access', username: tf.email, password: authHash,
      deviceIdentifier: '33333333-3333-4333-8333-333333333333', deviceName: 'setup', deviceType: '2', ...extra,
    }),
  });
  const j: any = await r.json();
  if (j.access_token) token = j.access_token;
  return { status: r.status, json: j };
}

export async function api(method: string, path: string, body?: unknown) {
  const r = await fetch(tf.server + '/api' + path, {
    tls: { rejectUnauthorized: false },
    method, headers: { ...H, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* html or empty */ }
  return { status: r.status, json, text };
}

/** Every 2FA call needs a fresh user-verification token, obtained by re-sending the master password hash. */
export async function uvt(kind: 'yubikey' | 'email' | 'webauthn' | 'authenticator'): Promise<string> {
  const r = await api('POST', `/two-factor/get-${kind}`, { masterPasswordHash: authHash });
  if (r.status !== 200) throw new Error(`get-${kind} ${r.status} ${r.text.slice(0, 200)}`);
  return r.json.userVerificationToken;
}

export async function disableAll() {
  for (const type of [0, 1, 2, 3, 7]) await api('POST', '/two-factor/disable', { masterPasswordHash: authHash, type });
}

/** Registers a WebAuthn credential through a CDP virtual authenticator, from a page on the server origin (rpId=localhost). */
export async function registerWebauthn(page: import('puppeteer-core').Page, name = 'Virtual key') {
  const ch = await api('POST', '/two-factor/get-webauthn-challenge', { masterPasswordHash: authHash, userVerificationToken: await uvt('webauthn') });
  if (ch.status !== 200) throw new Error(`challenge ${ch.status} ${ch.text.slice(0, 200)}`);
  const opts = ch.json.options;
  const userVerificationToken = await uvt('webauthn');
  const created = await page.evaluate(async (o) => {
    const u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const b = (a: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const cred = (await navigator.credentials.create({ publicKey: { ...o, challenge: u(o.challenge), user: { ...o.user, id: u(o.user.id) }, excludeCredentials: [] } })) as PublicKeyCredential;
    const r = cred.response as AuthenticatorAttestationResponse;
    return { id: cred.id, rawId: b(cred.rawId), type: cred.type, extensions: {}, response: { attestationObject: b(r.attestationObject), clientDataJson: b(r.clientDataJSON) } };
  }, opts);
  return api('PUT', '/two-factor/webauthn', { id: 1, name, deviceResponse: created, userVerificationToken });
}
