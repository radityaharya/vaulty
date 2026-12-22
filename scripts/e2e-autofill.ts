import type { Page, CDPSession } from 'puppeteer-core';
import { launch, send, seed, totp, freshTotpWindow, trackErrors } from './lib';
import { SITES, origin, startSites, type SiteName } from './sites';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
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

// clean up + seed one login per test site
const list = (await send(ext, { t: 'list' })).data;
for (const i of list.items.filter((i: any) => /^E2E/.test(i.name))) await send(ext, { t: 'deleteCipher', id: i.id, permanent: true });
const names = Object.keys(SITES) as SiteName[];
const SECRET = seed.totpSecret as string;
for (const n of names) {
  const s = await send(ext, { t: 'saveCipher', cipher: {
    id: null, type: 1, name: 'E2E login', notes: '', folderId: null, organizationId: null, collectionIds: [], favorite: false, reprompt: 0, fields: [],
    login: { username: 'user@example.com', password: `pw-${n}-Sup3r!`, totp: SECRET, uris: [{ uri: origin(n), match: null }] },
  } });
  if (!s.ok) console.log('seed failed', s.error);
}
// a login that must NOT match the sites (different registrable domain)
await send(ext, { t: 'saveCipher', cipher: {
  id: null, type: 1, name: 'E2E other', notes: '', folderId: null, organizationId: null, collectionIds: [], favorite: false, reprompt: 0, fields: [],
  login: { username: 'other@else.com', password: 'other-secret', totp: '', uris: [{ uri: 'https://else.example', match: null }] },
} });

// ---- shadow DOM probing via CDP (the root is `closed`, so page JS can't see it, but DevTools can)
async function shadowNode(cdp: CDPSession, cls: string): Promise<number | null> {
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const walk = (n: any): any => {
    if (n.attributes) { const i = n.attributes.indexOf('class'); if (i >= 0 && n.attributes[i + 1].split(' ').includes(cls) && n.nodeName === 'DIV') return n; }
    for (const c of [...(n.shadowRoots ?? []), ...(n.children ?? []), ...(n.contentDocument ? [n.contentDocument] : [])]) { const f = walk(c); if (f) return f; }
    return null;
  };
  return walk(root)?.nodeId ?? null;
}
async function probe(cdp: CDPSession, nodeId: number) {
  const { object } = await cdp.send('DOM.resolveNode', { nodeId });
  const res = await cdp.send('Runtime.callFunctionOn', {
    objectId: object.objectId!, returnByValue: true,
    functionDeclaration: `function(){const q=s=>this.querySelector(s);const cs=e=>e&&getComputedStyle(e);
      const r=this.getBoundingClientRect(), n=cs(q('.name')), row=q('.row')?.getBoundingClientRect();
      return {w:r.width,h:r.height,rowH:row?.height,font:n?.fontFamily,size:n?.fontSize,weight:n?.fontWeight,color:n?.color,
        ls:n?.letterSpacing,tt:n?.textTransform,bg:cs(this).backgroundColor,radius:cs(this).borderRadius,
        rows:[...this.querySelectorAll('.row .name')].map(e=>e.textContent),
        svgW:q('svg')?.getBoundingClientRect().width};}`,
  });
  return res.result.value as any;
}
async function menuFor(page: Page, cdp: CDPSession) {
  for (let i = 0; i < 40; i++) { const id = await shadowNode(cdp, 'menu'); if (id) return id; await sleep(100); }
  return null;
}

const looks: Record<string, any> = {};
const pixels: Record<string, string> = {};
for (const n of names) {
  const page = await browser.newPage();
  trackErrors(page, errors);
  await page.setViewport({ width: 700, height: 420 });
  await page.goto(`${origin(n)}/`);
  await page.focus('#u');
  const cdp = await page.createCDPSession();
  await cdp.send('DOM.enable');
  const menu = await menuFor(page, cdp);
  ok(!!menu, `[${n}] inline menu opens on focus`);
  if (!menu) { await page.close(); continue; }
  await sleep(350);
  await page.mouse.move(690, 410);
  const p = await probe(cdp, menu);
  looks[n] = p;
  ok(p.rows.length === 1 && p.rows[0] === 'E2E login', `[${n}] shows only the matching login (not the other-domain one)`, p.rows);
  // pixel capture of the menu interior
  const { model } = await cdp.send('DOM.getBoxModel', { nodeId: menu });
  const [x1, y1, , , x3, y3] = model.border;
  const clip = { x: x1 + 10, y: y1 + 10, width: x3 - x1 - 20, height: y3 - y1 - 20 }; // inside the 10px corner radius, so page background never shows through
  const png = (await page.screenshot({ clip, type: 'png' })) as Uint8Array;
  pixels[n] = createHash('sha256').update(png).digest('hex');
  if (n === 'normal' || n === 'hostile') writeFileSync(`${OUT}inline-menu${n === 'hostile' ? '-hostile-page' : ''}.png`, (await page.screenshot({ clip: { x: 0, y: 0, width: 700, height: 420 }, type: 'png' })) as Uint8Array);

  // the first login is already highlighted, so Enter fills username and password
  await page.keyboard.press('Enter');
  await sleep(300);
  const vals = await page.evaluate(() => ({ u: (document.getElementById('u') as HTMLInputElement).value, p: (document.getElementById('p') as HTMLInputElement).value }));
  ok(vals.u === 'user@example.com' && vals.p === `pw-${n}-Sup3r!`, `[${n}] keyboard fill sets username + password`, vals);
  ok(!(await shadowNode(cdp, 'menu')), `[${n}] menu closes after fill`);
  await page.close();
}

// "identical" assertions
const ref = looks[names[0]!];
for (const n of names) {
  const p = looks[n]; if (!p) continue;
  const same = ['w', 'rowH', 'font', 'size', 'weight', 'color', 'ls', 'tt', 'bg', 'radius', 'svgW'].every((k) => p[k] === ref[k]);
  ok(same, `[${n}] computed metrics identical to [${names[0]}]`, { p, ref });
}
const hashes = new Set(Object.values(pixels));
ok(hashes.size === 1, `menu interior pixels identical across ${names.length} sites (${hashes.size} distinct)`, pixels);
ok(ref && ref.w === 288 && /Instrument Sans/.test(ref.font) && ref.size === '13px', 'menu is 288px wide, 13px, Instrument Sans (px sizing, unaffected by root font-size)', ref);

// non-16px roots really are non-16px
for (const n of ['smallRoot', 'bigRoot'] as SiteName[]) {
  const pg = await browser.newPage();
  await pg.goto(`${origin(n)}/`);
  const fs = await pg.evaluate(() => getComputedStyle(document.documentElement).fontSize);
  ok(fs !== '16px', `[${n}] page root font-size is ${fs}`);
  await pg.close();
}

// typing in the username field filters the menu, with the typed part in bold
{
  for (const [name, username] of [['E2E mail', 'rad@example.com'], ['E2E radio', 'someone@else.com']]) await send(ext, { t: 'saveCipher', cipher: {
    id: null, type: 1, name, notes: '', folderId: null, organizationId: null, collectionIds: [], favorite: false, reprompt: 0, fields: [],
    login: { username, password: `pw-${name}`, totp: '', uris: [{ uri: origin('normal'), match: null }] },
  } });
  const page = await browser.newPage();
  await page.setViewport({ width: 700, height: 420 });
  await page.goto(`${origin('normal')}/`);
  await page.focus('#u');
  const cdp = await page.createCDPSession(); await cdp.send('DOM.enable');
  const look = async () => {
    await sleep(350);
    const m = await shadowNode(cdp, 'menu'); if (!m) return null;
    const { object } = await cdp.send('DOM.resolveNode', { nodeId: m });
    return (await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId!, returnByValue: true, functionDeclaration: `function(){return {rows:[...this.querySelectorAll('.row .name')].map(e=>e.textContent),bold:[...this.querySelectorAll('b')].map(e=>e.textContent)}}` })).result.value as { rows: string[]; bold: string[] };
  };
  const clear = async () => { for (const _ of await page.$eval('#u', (e) => (e as HTMLInputElement).value)) await page.keyboard.press('Backspace'); };
  await menuFor(page, cdp);
  ok((await look())?.rows.length === 3, 'all three logins are offered before typing', await look());
  await page.keyboard.type('RAD');
  const some = await look();
  ok(some?.rows.join() === 'E2E mail,E2E radio' && some.bold.join() === 'rad,rad', 'typing keeps the logins whose name or username contains it, in bold', some);
  writeFileSync(`${OUT}inline-menu-search.png`, (await page.screenshot({ clip: { x: 0, y: 0, width: 700, height: 420 }, type: 'png' })) as Uint8Array);
  await page.keyboard.type('zzz');
  ok((await look()) === null, 'the menu goes away when nothing matches');
  await clear();
  ok((await look())?.rows.length === 3, 'and comes back with every login when the text is removed');
  await page.keyboard.type('radio', { delay: 15 }); await look();
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await sleep(400);
  const got = await page.evaluate(() => ['u', 'p'].map((i) => (document.getElementById(i) as HTMLInputElement).value).join());
  ok(got === 'someone@else.com,pw-E2E radio', 'picking a filtered login replaces the typed text', got);
  await clear(); await page.keyboard.type('r'); await look(); await page.keyboard.press('Escape'); await page.keyboard.type('ad');
  ok((await look()) === null, 'after Escape, typing does not bring it back');
  await page.focus('#p'); await sleep(200);
  await page.evaluate(() => { (document.getElementById('u') as HTMLInputElement).value = 'else'; });
  await page.focus('#u');
  ok((await look())?.rows.length === 3, 'text that was already in the field does not filter');
  await page.close();
}

// details beside the menu, grouping by host, and the button following focus
{
  await browser.defaultBrowserContext().overridePermissions(`chrome-extension://${id}`, ['clipboard-read', 'clipboard-write']);
  const at = 'http://mail.multi.localhost:4101';
  for (const [name, username, uri] of [['E2E a-chat', 'chat-user', 'http://chat.multi.localhost:4101'], ['E2E z-mail', 'mail-user', at]]) await send(ext, { t: 'saveCipher', cipher: {
    id: null, type: 1, name, notes: '', folderId: null, organizationId: null, collectionIds: [], favorite: false, reprompt: 0, fields: [],
    login: { username, password: `secret-${username}`, totp: '', uris: [{ uri, match: null }] },
  } });
  const page = await browser.newPage();
  trackErrors(page, errors);
  await page.setViewport({ width: 700, height: 420 });
  await page.goto(`${at}/`);
  const cdp = await page.createCDPSession(); await cdp.send('DOM.enable');
  const ask = async (cls: string, fn: string) => {
    const n = await shadowNode(cdp, cls); if (!n) return null;
    const { object } = await cdp.send('DOM.resolveNode', { nodeId: n });
    return (await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId!, returnByValue: true, functionDeclaration: `function(){${fn}}` })).result.value as any;
  };
  const trigger = () => ask('root', `return !!this.querySelector('.trigger')`);
  await page.focus('#u'); await menuFor(page, cdp); await sleep(500);
  const m = await ask('menu', `return {rows:[...this.querySelectorAll('.row .name')].map(e=>e.textContent),heads:[...this.querySelectorAll('.head')].map(e=>e.textContent),on:this.querySelector('[aria-selected=true] .name')?.textContent,foot:[...this.querySelectorAll('.foot-btn')].map(e=>e.textContent)}`);
  ok(m?.rows.join() === 'E2E z-mail,E2E a-chat' && m.heads[1] === 'Elsewhere on multi.localhost' && m.on === 'E2E z-mail', 'the login for this very host comes first, highlighted, with the rest of the domain below', m);
  ok(m?.foot.join() === 'New login,Search vault', 'the menu offers a new login and vault search', m);
  const text = () => ask('card', `return this.textContent`);
  const c = await text();
  ok(c?.includes('mail-user') && !c.includes('secret-'), 'details of the highlighted login are shown, without the password', c);
  writeFileSync(`${OUT}inline-menu-details.png`, (await page.screenshot({ clip: { x: 0, y: 0, width: 700, height: 420 }, type: 'png' })) as Uint8Array);
  const box = (await ask('card', `const r=this.querySelector('[aria-label="Copy password"]').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]`)) ?? [500, 200];
  await page.mouse.move(100, 130); await page.mouse.move(box[0], box[1], { steps: 12 }); await sleep(300);
  ok((await text())?.includes('mail-user'), 'the details stay while the pointer moves to them', await text());
  await page.mouse.click(box[0], box[1]); await sleep(500);
  ok(await ask('card', `return !!this.querySelector('.done')`), 'copy shows a check mark');
  ok(!!(await shadowNode(cdp, 'menu')), 'and the menu stays open');
  await page.keyboard.press('ArrowDown'); await sleep(250);
  ok((await text())?.includes('chat-user'), 'the details follow the arrow keys', await text());
  await ext.bringToFront(); await sleep(200);
  ok((await ext.evaluate(() => navigator.clipboard.readText())) === 'secret-mail-user', 'the right password is on the clipboard');
  await page.bringToFront(); await page.focus('#p'); await page.focus('#u'); await sleep(500);
  ok(await trigger(), 'the button is there while the field has focus');
  await page.mouse.click(600, 390); await sleep(300);
  ok(!(await trigger()) && !(await shadowNode(cdp, 'menu')), 'clicking elsewhere on the page removes the button and the menu');
  await page.focus('#u'); await menuFor(page, cdp); await sleep(400);
  const second = await ask('menu', `const r=this.querySelectorAll('.row')[1].getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]`);
  await page.mouse.move(second[0], second[1] - 3); await sleep(700); await page.mouse.click(second[0], second[1]); await sleep(900);
  ok((await page.$eval('#p', (e) => (e as HTMLInputElement).value)) === 'secret-chat-user', 'a mouse click fills while the details are showing');
  await page.$eval('#u', (e) => { (e as HTMLInputElement).value = ''; });
  await page.focus('#p'); await page.focus('#u'); await menuFor(page, cdp); await sleep(400);
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
  const opened = browser.waitForTarget((t) => t.url().includes('manager.html'), { timeout: 8000 });
  await page.keyboard.press('Enter');
  const tab = (await (await opened).page())!;
  await tab.waitForSelector('#f-name'); await sleep(300);
  const filled = await tab.evaluate(() => [...document.querySelectorAll('input')].map((i) => i.value));
  ok(filled.includes(at) && filled.includes('mail.multi.localhost'), 'New login opens the full tab with the site filled in', filled);
  await tab.close(); await page.close();
}

// no-match / locked
{
  const page = await browser.newPage();
  await page.setViewport({ width: 700, height: 420 });
  await page.goto('http://127.0.0.1:4101/');
  await page.focus('#u');
  const cdp = await page.createCDPSession(); await cdp.send('DOM.enable');
  const m = await menuFor(page, cdp);
  const p = m ? await probe(cdp, m) : null;
  ok(!!m && p.rows.length === 0, 'unmatched host (127.0.0.1) offers no logins', p);
  await page.keyboard.press('Escape');
  await sleep(150);
  ok(!(await shadowNode(cdp, 'menu')), 'Escape closes the menu');
  await page.close();
}

await send(ext, { t: 'lock' });
{
  const page = await browser.newPage();
  await page.setViewport({ width: 700, height: 420 });
  await page.goto(`${origin('normal')}/`);
  await page.focus('#u');
  const cdp = await page.createCDPSession(); await cdp.send('DOM.enable');
  const m = await menuFor(page, cdp);
  const txt = m ? await probe(cdp, m) : null;
  ok(!!m && txt.rows[0] === 'Vaulty is locked', 'locked vault shows the "Vaulty is locked" row and no credentials', txt);
  await page.close();
}

ok(errors.filter((e) => !/Failed to load resource/.test(e)).length === 0, 'no console/page errors', errors);
console.log(fail ? `FAILED ${pass} passed, ${fail} failed` : `ALL PASSED ${pass} passed, 0 failed`);
stop();
await browser.close();
process.exit(fail ? 1 : 0);
