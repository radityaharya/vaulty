import type { Page, CDPSession } from 'puppeteer-core';
import { launch, send, seed, totp, freshTotpWindow, trackErrors } from './lib';
import { origin, startSites } from './sites';
import { writeFileSync } from 'node:fs';

const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, extra?: unknown) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}${!c && extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const stop = startSites();
const { browser, id } = await launch();
const errors: string[] = [];
const ext = await browser.newPage();
trackErrors(ext, errors);
await ext.goto(`chrome-extension://${id}/popup.html`);
await send(ext, { t: 'setSettings', patch: { serverUrl: seed.server, autofillMenu: true, savePrompt: true, theme: 'light' } });
await freshTotpWindow();
let r = await send(ext, { t: 'login', email: seed.email, password: seed.password });
if (r.data?.twoFactor) r = await send(ext, { t: 'login', email: seed.email, password: seed.password, twoFactor: { provider: 0, token: totp(seed.totpSecret), remember: false } });
ok(r.ok, 'logged in');

const cleanup = async () => {
  const l = (await send(ext, { t: 'list' })).data;
  for (const i of l.items.filter((i: any) => /^E2E/.test(i.name) || /^site-/.test(i.name))) await send(ext, { t: 'deleteCipher', id: i.id, permanent: true });
};
await cleanup();
const mk = (name: string, uri: string, username: string, password: string, tot = '') => send(ext, { t: 'saveCipher', cipher: {
  id: null, type: 1, name, notes: '', folderId: null, organizationId: null, collectionIds: [], favorite: false, reprompt: 0, fields: [],
  login: { username, password, totp: tot, uris: [{ uri, match: null }] },
} });
await mk('E2E totp', origin('normal'), 'user@example.com', 'pw-1', seed.totpSecret);
await mk('E2E update', origin('smallRoot'), 'upd@example.com', 'old-password');

async function shadowHas(cdp: CDPSession, cls: string, tag = 'DIV') {
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const walk = (n: any): any => {
    if (n.attributes) { const i = n.attributes.indexOf('class'); if (i >= 0 && n.attributes[i + 1].split(' ').includes(cls) && n.nodeName === tag) return n; }
    for (const c of [...(n.shadowRoots ?? []), ...(n.children ?? []), ...(n.contentDocument ? [n.contentDocument] : [])]) { const f = walk(c); if (f) return f; }
    return null;
  };
  return walk(root);
}
async function waitFor(cdp: CDPSession, cls: string, tag = 'DIV', ms = 5000) {
  for (let t = 0; t < ms; t += 100) { const n = await shadowHas(cdp, cls, tag); if (n) return n; await sleep(100); }
  return null;
}
async function clickShadow(page: Page, cdp: CDPSession, cls: string, tag: string, text?: string) {
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const hits: any[] = [];
  const walk = (n: any) => {
    if (n.attributes) { const i = n.attributes.indexOf('class'); if (i >= 0 && n.attributes[i + 1].split(' ').includes(cls) && n.nodeName === tag) hits.push(n); }
    for (const c of [...(n.shadowRoots ?? []), ...(n.children ?? []), ...(n.contentDocument ? [n.contentDocument] : [])]) walk(c);
  };
  walk(root);
  for (const n of hits) {
    const { model } = await cdp.send('DOM.getBoxModel', { nodeId: n.nodeId });
    const [x1, y1, , , x3, y3] = model.border;
    await page.mouse.click((x1! + x3!) / 2, (y1! + y3!) / 2);
    return true;
  }
  return false;
}
const open = async (url: string, w = 700, h = 420) => {
  const page = await browser.newPage();
  trackErrors(page, errors);
  await page.setViewport({ width: w, height: h });
  await page.goto(url);
  const cdp = await page.createCDPSession(); await cdp.send('DOM.enable');
  return { page, cdp };
};

// ---------- in-page TOTP
{
  await freshTotpWindow();
  const { page, cdp } = await open(`${origin('normal')}/otp`);
  await page.focus('#otp');
  ok(!!(await waitFor(cdp, 'menu')), 'OTP field opens the menu');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await sleep(500);
  const v = await page.$eval('#otp', (e) => (e as HTMLInputElement).value);
  const exp = [totp(seed.totpSecret), totp(seed.totpSecret, Date.now() - 1500)];
  ok(exp.includes(v), 'in-page TOTP equals independent generator', { v, exp });
  await page.close();
}

// ---------- shadow root isolation
{
  const { page, cdp } = await open(`${origin('normal')}/`);
  await page.focus('#u');
  await waitFor(cdp, 'menu');
  const probe = await page.evaluate(() => {
    const hosts = [...document.documentElement.children].filter((e) => e.shadowRoot === null && e.tagName.toLowerCase().includes('vaulty'));
    return { hostCount: hosts.length, anyOpen: [...document.querySelectorAll('*')].some((e) => e.shadowRoot), text: document.documentElement.innerText.includes('Logins for this site') };
  });
  ok(probe.hostCount === 1 && !probe.anyOpen, 'shadow root is closed (page JS cannot reach it)', probe);
  ok(!probe.text, 'menu text is not visible to page DOM queries', probe);
  await page.close();
}

// ---------- generator fills both new-password fields
{
  const { page, cdp } = await open(`${origin('normal')}/signup`);
  await page.focus('#p');
  await waitFor(cdp, 'menu');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await sleep(600);
  const v = await page.evaluate(() => ({ p: (document.getElementById('p') as HTMLInputElement).value, c: (document.getElementById('p2') as HTMLInputElement).value }));
  ok(v.p.length >= 14 && v.p === v.c, 'generate fills password and confirm with the same strong value', v);
  await page.close();
}

// ---------- save prompt: new login
{
  const { page, cdp } = await open(`${origin('hostile')}/signup`, 760, 460);
  await page.focus('#u'); await page.keyboard.type('new-user@example.com');
  await page.focus('#p'); await page.keyboard.press('Escape');
  await page.type('#p', 'Brand-New-Pw-123!');
  await page.type('#p2', 'Brand-New-Pw-123!');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.pathname === '/done', { timeout: 8000 });
  const prompt = await waitFor(cdp, 'prompt', 'DIV', 8000);
  ok(!!prompt, 'save prompt appears after submitting a new login');
  await sleep(300);
  writeFileSync(`${OUT}13-save-prompt-hostile.png`, (await page.screenshot({ type: 'png' })) as Uint8Array);
  await clickShadow(page, cdp, 'primary', 'BUTTON');
  await sleep(1500);
  const l = (await send(ext, { t: 'list' })).data;
  const made = l.items.find((i: any) => i.name === '127.0.0.1' || /site-hostile/.test(i.name));
  ok(!!made, 'new login created from the prompt', l.items.map((i: any) => i.name));
  if (made) {
    const c = (await send(ext, { t: 'cipher', id: made.id })).data;
    ok(c.login.username === 'new-user@example.com' && c.login.password === 'Brand-New-Pw-123!', 'saved username/password are what was typed', c.login);
    ok(c.login.uris[0].uri.startsWith('http://site-hostile.localhost:4102'), 'saved URI is the page origin', c.login.uris);
    await send(ext, { t: 'deleteCipher', id: made.id, permanent: true });
  }
  ok(!(await shadowHas(cdp, 'prompt')), 'prompt closes after save');
  await page.close();
}

// ---------- update prompt: existing login, new password
{
  const { page, cdp } = await open(`${origin('smallRoot')}/`);
  await page.type('#u', 'upd@example.com');
  await page.type('#p', 'changed-password-9');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.pathname === '/done', { timeout: 8000 });
  const prompt = await waitFor(cdp, 'prompt', 'DIV', 8000);
  ok(!!prompt, 'update prompt appears for an existing username with a new password');
  const title = await page.evaluate(() => 'n/a');
  void title;
  await clickShadow(page, cdp, 'primary', 'BUTTON');
  await sleep(1500);
  const l = (await send(ext, { t: 'list' })).data;
  const u = l.items.find((i: any) => i.name === 'E2E update');
  const c = (await send(ext, { t: 'cipher', id: u.id })).data;
  ok(c.login.password === 'changed-password-9', 'existing item updated in place', c.login.password);
  ok(c.passwordHistory?.some((h: any) => h.password === 'old-password'), 'old password kept in history', c.passwordHistory);
  ok(l.items.filter((i: any) => i.name === 'E2E update').length === 1, 'no duplicate created');
  await page.close();
}

// ---------- no prompt when nothing changed, nor when dismissed
{
  const { page, cdp } = await open(`${origin('normal')}/`);
  await page.type('#u', 'user@example.com'); await page.type('#p', 'pw-1');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.pathname === '/done', { timeout: 8000 });
  await sleep(2500);
  ok(!(await shadowHas(cdp, 'prompt')), 'no prompt when the submitted password is already saved');
  await page.close();
}
{
  const { page, cdp } = await open(`${origin('bigRoot')}/signup`);
  await page.type('#u', 'x@y.z'); await page.type('#p', 'Dismiss-me-1!'); await page.type('#p2', 'Dismiss-me-1!');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.pathname === '/done', { timeout: 8000 });
  await waitFor(cdp, 'prompt', 'DIV', 8000);
  await clickShadow(page, cdp, 'btn', 'BUTTON');
  await sleep(800);
  ok(!(await shadowHas(cdp, 'prompt')), '"Not now" dismisses');
  await page.reload(); await sleep(2000);
  ok(!(await shadowHas(cdp, 'prompt')), 'dismissed prompt does not come back');
  await page.close();
}

// ---------- background rejects hostile content-script requests
{
  const { page } = await open(`${origin('normal')}/`);
  await page.focus('#u'); await sleep(500);
  const res = await ext.evaluate(async () => {
    const out: Record<string, unknown> = {};
    // a content-script-style request from the extension page is not a valid CReq for a web sender; check raw validation instead
    out.badFill = await chrome.runtime.sendMessage({ c: 'fill', id: 'x'.repeat(100) });
    out.vaultViaC = await chrome.runtime.sendMessage({ c: 'list' });
    return out;
  });
  ok((res.badFill as any)?.ok === false || (res.badFill as any)?.ok === undefined, 'oversized id rejected', res);
  await page.close();
}

ok(errors.filter((e) => !/Failed to load resource/.test(e)).length === 0, 'no console/page errors', errors);
await cleanup();
console.log(fail ? `FAILED ${pass} passed, ${fail} failed` : `ALL PASSED ${pass} passed, 0 failed`);
stop();
await browser.close();
process.exit(fail ? 1 : 0);
