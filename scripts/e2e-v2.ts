// Accounts on Bitwarden's V2 encryption, which Vaulty can't handle yet: it has to refuse them without changing anything.
import { ManagedSettingsClient, PasswordManagerClient } from '../packages/core/node_modules/@bitwarden/sdk-internal';
import { ApiClient, CLIENT_VERSION } from '../packages/core/src/api/client';
import { launch, send } from './lib';
import { account, PASSWORD, SERVER } from './account';

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, extra?: unknown) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}${!c && extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`); };

// a real V2 account, made by the Bitwarden SDK
const old = await account('e2e-v1@vaulty.local'); // also loads the SDK
await old.wipe();
const email = `e2e-v2-${Date.now()}@vaulty.local`;
const r = await fetch(`${SERVER}/identity/accounts/register/send-verification-email`, { method: 'POST', headers: ApiClient.headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ email, name: 'V2' }) });
const token = (await r.text()).replace(/^"|"$/g, '');
const sdk = new PasswordManagerClient(async () => '', { apiUrl: `${SERVER}/api`, identityUrl: `${SERVER}/identity`, bitwardenClientVersion: CLIENT_VERSION } as never, new ManagedSettingsClient());
const made = await sdk.auth().registration().post_keys_for_user_password_registration({ email, salt: email, master_password: PASSWORD, email_verification_token: token } as never);
ok('V2' in made.account_cryptographic_state, 'the SDK made a V2 account', Object.keys(made.account_cryptographic_state));

const { browser, id } = await launch();
const page = await browser.newPage();
await page.goto(`chrome-extension://${id}/popup.html`);
await send(page, { t: 'setSettings', patch: { serverUrl: SERVER } });
const inV2 = await send(page, { t: 'login', email, password: PASSWORD });
ok(!inV2.ok && /V2 encryption/.test(inV2.error ?? ''), 'login to a V2 account is refused with the reason', inV2);
const kept = await page.evaluate(() => chrome.storage.local.get(['account', 'sync']));
ok(!kept.account && !kept.sync && (await send(page, { t: 'status' })).data.status === 'loggedOut', 'nothing of it is kept');

// a V1 account that gets upgraded in another app while Vaulty is open
ok((await send(page, { t: 'login', email: old.email, password: PASSWORD })).ok, 'a V1 account on the same server still logs in');
const item = (name: string, cid: string | null = null) => ({ t: 'saveCipher', cipher: { id: cid, type: 1, name, notes: '', folderId: null, organizationId: null, collectionIds: [], favorite: false, reprompt: 0, login: { username: 'u', password: 'p', totp: '', uris: [] }, fields: [] } });
const saved = await send(page, item('before'));
ok(saved.ok, 'and saves items', saved);
const sw = (await (await browser.waitForTarget((t) => t.type() === 'service_worker')).worker())!;
await sw.evaluate(() => {
  const real = globalThis.fetch;
  (globalThis as any).writes = [];
  globalThis.fetch = async (input: any, init?: any) => {
    const url = String(input?.url ?? input), method = init?.method ?? 'GET';
    if (method !== 'GET' && !url.includes('/identity/')) (globalThis as any).writes.push(`${method} ${url}`);
    const res = await real(input, init);
    if (!/\/api\/(sync|accounts\/profile)/.test(url)) return res;
    const body = await res.json();
    (body.profile ?? body).accountKeys = { signatureKeyPair: { wrappedSigningKey: '7.x' }, securityState: { securityVersion: 2 } };
    return new Response(JSON.stringify(body), { status: res.status, headers: { 'Content-Type': 'application/json' } });
  };
});
const refused = async (name: string, req: unknown) => { const x = await send(page, req); ok(!x.ok && /V2 encryption/.test(x.error ?? ''), `after an upgrade elsewhere, ${name} is refused`, x); };
await refused('a new item', item('after'));
await refused('an edit', item('changed', saved.data));
await refused('a favorite', { t: 'setFavorite', id: saved.data, favorite: true });
await refused('a folder', { t: 'saveFolder', id: null, name: 'after' });
await refused('an attachment', { t: 'addAttachment', id: saved.data, fileName: 'a.txt', data: 'aGk=' });
await refused('a sync', { t: 'sync' });
ok((await sw.evaluate(() => (globalThis as any).writes.length)) === 0, 'no write reached the server', await sw.evaluate(() => (globalThis as any).writes));
ok((await send(page, { t: 'cipher', id: saved.data })).data?.name === 'before', 'the last synced copy stays readable');
const server = await old.sync();
ok(server.ciphers.length === 1 && server.folders.every((f: any) => f.name !== 'after'), 'the server copy is unchanged', server.ciphers.length);
await old.wipe();

console.log(fail ? `FAILED ${pass} passed, ${fail} failed` : `ALL PASSED ${pass} passed, 0 failed`);
await browser.close();
process.exit(fail ? 1 : 0);
