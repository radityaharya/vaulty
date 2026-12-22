// Website icons: where they come from, how they are kept, and that turning them off removes them.
// A proxy in front of the test server answers /icons itself, so nothing here needs the internet.
import type { CDPSession } from 'puppeteer-core';
import { launch, send, trackErrors } from './lib';
import { account, login, PASSWORD, SERVER } from './account';
import { loginPage } from './sites';

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, extra?: unknown) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}${!c && extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => Promise<unknown>, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await f()) return true; return false; };

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKklEQVR4nGOQz39NU8QwasGoBaMWjFowasGoBaMWjFowasGoBaMWDBULADO75ExlfqJzAAAAAElFTkSuQmCC', 'base64');
const asked: { host: string; auth: boolean }[] = [];
let elsewhere = 0;
const other = Bun.serve({ port: 4603, hostname: '127.0.0.1', fetch: () => { elsewhere++; return new Response(PNG, { headers: { 'content-type': 'image/png' } }); } });
const proxy = Bun.serve({
  port: 4601, hostname: '127.0.0.1',
  async fetch(q) {
    const u = new URL(q.url);
    const host = /^\/icons\/([^/]+)\/icon\.png$/.exec(u.pathname)?.[1];
    if (!host) {
      const headers = new Headers(q.headers); headers.delete('host'); headers.set('accept-encoding', 'identity');
      const r = await fetch(SERVER + u.pathname + u.search, { method: q.method, headers, body: q.body ? await q.arrayBuffer() : undefined });
      return new Response(await r.arrayBuffer(), { status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? '' } });
    }
    asked.push({ host, auth: q.headers.has('authorization') || q.headers.has('cookie') });
    if (host === 'site.example.com') return new Response(PNG, { headers: { 'content-type': 'image/png' } });
    if (host === 'moved.example.org') return Response.redirect('http://127.0.0.1:4603/leak', 302);
    if (host === 'junk.example.net') return new Response('<html>not an image</html>', { headers: { 'content-type': 'image/png' } });
    return new Response(null, { status: 404 });
  },
});
// a page whose own rules forbid every image
const web = Bun.serve({ port: 4602, hostname: '127.0.0.1', fetch: () => new Response(loginPage('body{background:#fff}'), { headers: { 'content-type': 'text/html', 'content-security-policy': "img-src 'none'" } }) });

const a = await account('e2e-icons@vaulty.local');
await a.wipe();
for (const [name, uri] of [['Site', 'http://site.example.com:4602'], ['Moved', 'https://moved.example.org'], ['Junk', 'https://junk.example.net'], ['Missing', 'https://missing.example.edu'],
  ['Router', 'http://10.0.0.1'], ['Homelab', 'http://nas.local'], ['Dev', 'http://localhost:3000']] as const) await a.add({ name, login: login('me', `pw-${name}`, uri) });

const { browser, id } = await launch(['--host-resolver-rules=MAP site.example.com 127.0.0.1']);
const errors: string[] = [];
const page = await browser.newPage(); trackErrors(page, errors);
await page.setViewport({ width: 400, height: 600 });
await page.goto(`chrome-extension://${id}/popup.html`);
const rpc = (r: unknown) => send(page, r);
await rpc({ t: 'setSettings', patch: { serverUrl: 'http://localhost:4601' } });
const r = await rpc({ t: 'login', email: a.email, password: PASSWORD });
ok(r.ok && r.data?.ok, 'logged in', r);
await page.waitForSelector('[role=option]');
const shown = () => page.evaluate(() => [...document.querySelectorAll('[role=option]')].filter((o) => (o.querySelector('img') as HTMLImageElement | null)?.naturalWidth).map((o) => o.querySelector('[data-testid=row-name]')?.textContent));
ok(await until(async () => (await shown()).length > 0), 'an icon appears in the open list without reloading');
await sleep(1000);
ok((await shown()).join() === 'Site', 'items without an icon keep their letter', await shown());
await page.screenshot({ path: new URL('../docs/screenshots/site-icons.png', import.meta.url).pathname });
const hosts = () => asked.map((x) => x.host).sort().join();
ok(hosts() === 'junk.example.net,missing.example.edu,moved.example.org,site.example.com', 'each public site is asked for once, private names and addresses never', hosts());
ok(asked.every((x) => !x.auth), 'requests carry no login token or cookie');
ok(elsewhere === 0, 'a redirect to another icon service is not followed');
const stored = () => page.evaluate(async () => (await chrome.storage.local.get('icons')).icons as string | undefined);
const s = await stored();
ok(!!s?.startsWith('2.') && !s.includes('example') && !s.includes('webp'), 'the stored icons are encrypted', s?.slice(0, 40));

const n = asked.length;
await page.reload(); await page.waitForSelector('[role=option]');
ok(await until(async () => (await shown()).join() === 'Site'), 'reopening shows the icon again');
const worker = await browser.waitForTarget((t) => t.type() === 'service_worker');
await (await worker.worker())!.close(); await sleep(400);
await page.reload(); await page.waitForSelector('[role=option]');
ok(await until(async () => (await shown()).join() === 'Site') && asked.length === n, 'also after the worker restarts, all without asking the server again', asked.slice(n));

{
  const p = await browser.newPage(); await p.setViewport({ width: 700, height: 420 });
  await p.goto('http://site.example.com:4602/'); await p.focus('#u'); await sleep(1500);
  const cdp: CDPSession = await p.createCDPSession(); await cdp.send('DOM.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const walk = (x: any): any => (x.nodeName === 'CANVAS' ? x : [...(x.shadowRoots ?? []), ...(x.children ?? [])].map(walk).find(Boolean));
  const c = walk(root);
  const px = c && (await cdp.send('Runtime.callFunctionOn', { objectId: (await cdp.send('DOM.resolveNode', { nodeId: c.nodeId })).object.objectId!, returnByValue: true, functionDeclaration: 'function(){return this.getContext("2d").getImageData(this.width>>1,this.height>>1,1,1).data[3]}' })).result.value;
  ok(px === 255, 'the in-page menu draws it, even where the page forbids images', px);
  await p.close(); await page.bringToFront();
}

await rpc({ t: 'setSettings', patch: { siteIcons: false } });
ok(await until(async () => !(await shown()).length) && (await stored()) === undefined, 'turning icons off removes them from the list and the disk');
await rpc({ t: 'setSettings', patch: { siteIcons: true } });
ok(await until(async () => !!(await stored())), 'turning them on fetches them again');
await rpc({ t: 'lock' });
ok(Object.keys((await rpc({ t: 'icons' })).data ?? {}).length === 0, 'a locked vault gives no icons');
await rpc({ t: 'unlock', password: PASSWORD }); await rpc({ t: 'icons' }); await sleep(300);
await rpc({ t: 'logout' }); await sleep(1500);
ok((await stored()) === undefined, 'logging out deletes them');
ok(errors.length === 0, 'no console/page errors', errors);

await a.wipe();
console.log(fail ? `FAILED ${pass} passed, ${fail} failed` : `ALL PASSED ${pass} passed, 0 failed`);
for (const x of [proxy, web, other]) x.stop(true);
await browser.close();
process.exit(fail ? 1 : 0);
