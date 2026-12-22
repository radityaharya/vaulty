// Signing in with passkeys that another app put in the vault, and pages that ask without a click.
import type { Page } from 'puppeteer-core';
import { launch, send } from './lib';
import { account, login, PASSWORD, SERVER } from './account';
import { createPasskey } from '../packages/core/src/fido2/authenticator';

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, extra?: unknown) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}${!c && extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rand = (n: number) => Buffer.from(crypto.getRandomValues(new Uint8Array(n))).toString('base64url');

const SITE = 'http://localhost:4701';
const make = async () => (await createPasskey({
  rpId: 'localhost', rpName: 'Site', origin: SITE, challenge: rand(32), user: { id: rand(16), name: 'r', displayName: 'Raditya' }, discoverable: true, userVerified: true,
})).credential;
const b64Id = rand(32);
const a = await account('e2e-hostile@vaulty.local');
await a.wipe();
const add = async (name: string, credentialId?: string) => { const c = await make(); return a.add({ name, login: { ...login('r', 'x', SITE), fido2Credentials: [{ ...c, credentialId: credentialId ?? c.credentialId }] } }); };
await add('Prefixed', `b64.${b64Id}`);
await add('Other');
await add('Damaged', 'b64.%%%');

const get = (allow: string) => `navigator.credentials.get({publicKey:{challenge:new Uint8Array(32),rpId:'localhost',allowCredentials:${allow}}}).then(c=>window.r=c.id,e=>window.r=e.name)`;
const only = `[{type:'public-key',id:Uint8Array.from(atob('${Buffer.from(b64Id, 'base64url').toString('base64')}'),c=>c.charCodeAt(0))}]`;
const pages: Record<string, string> = { '/only': `<button id=n>go</button><script>n.onclick=()=>{${get(only)}}</script>`, '/any': `<button id=n>go</button><script>n.onclick=()=>{${get('[]')}}</script>`, '/auto': `<script>${get('[]')}</script>` };
const server = Bun.serve({ port: 4701, hostname: '127.0.0.1', fetch: (q) => new Response('<!doctype html>' + (pages[new URL(q.url).pathname] ?? ''), { headers: { 'content-type': 'text/html' } }) });

const { browser, id } = await launch();
const ext = await browser.newPage();
await ext.goto(`chrome-extension://${id}/popup.html`);
await send(ext, { t: 'setSettings', patch: { serverUrl: SERVER, passkeys: true } });
let r = await send(ext, { t: 'login', email: a.email, password: PASSWORD });
for (let i = 0; i < 6 && /Too many/.test(r.error ?? ''); i++) { await sleep(5000); r = await send(ext, { t: 'login', email: a.email, password: PASSWORD }); }
ok(r.ok && r.data?.ok, 'logged in', r);

async function prompt(act: () => Promise<unknown>): Promise<Page | null> {
  const wait = browser.waitForTarget((t) => t.url().includes('passkey.html'), { timeout: 4000 }).then((t) => t, () => null);
  await act();
  const p = (await (await wait)?.asPage()) ?? null;
  if (p) { await p.waitForSelector('[data-testid=pk-choice]'); await sleep(900); }
  return p;
}
const page = await browser.newPage();
await page.goto(`${SITE}/only`);
let w = await prompt(() => page.click('#n'));
ok(!!w, 'a passkey with a "b64." id is found when the site names it');
ok((await w?.$$('[data-testid=pk-choice]'))?.length === 1, 'only the passkey the site accepts is offered');
await w?.click('[data-testid=pk-approve]').catch(() => {}); await sleep(800);
const used = await page.evaluate(() => (window as any).r);
ok(used === b64Id, 'and signs in with the id the site knows', used);

await page.goto(`${SITE}/any`);
w = await prompt(() => page.click('#n'));
ok((await w?.$$('[data-testid=pk-choice]'))?.length === 2, 'one damaged passkey does not hide the others');
await w?.close(); await page.close(); await sleep(300);

const fresh = await browser.newPage();
w = await prompt(() => fresh.goto(`${SITE}/auto`));
ok(!!w, 'a page that asks while loading gets the Vaulty window');
await w?.close(); await sleep(3300);
w = await prompt(() => fresh.goto(`${SITE}/auto`));
ok(!w, 'but only once, until the user touches the page');

await a.wipe();
console.log(fail ? `FAILED ${pass} passed, ${fail} failed` : `ALL PASSED ${pass} passed, 0 failed`);
server.stop(true);
await browser.close();
process.exit(fail ? 1 : 0);
