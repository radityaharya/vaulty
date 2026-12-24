// The page is the attacker here: every check is something a hostile site, or a badly timed lock, must not get away with.
import { launch, send } from './lib';
import { account, login, PASSWORD, SERVER } from './account';
import * as sdk from '../packages/core/node_modules/@bitwarden/sdk-internal';

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, extra?: unknown) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}${!c && extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const a = await account('e2e-hostile@vaulty.local');
await a.wipe();
await a.add({ name: 'Corp', login: login('alice', 'S3cret-corp', 'https://login.corp.localhost', 'JBSWY3DPEHPK3PXP') });
await a.add({ name: 'Plain', login: login('carol', 'S3cret-plain', 'http://plain.localhost:4501', 'JBSWY3DPEHPK3PXP') });
await a.add({ name: 'Reprompt', reprompt: 1, notes: 'secret-note', login: login('bob', 'S3cret-reprompt', 'http://rp.localhost:4501') });
await a.add({ name: 'Linked', login: login('dave', 'pw-dave', 'http://linked.localhost:4501'), fields: [{ name: 'user', value: '', type: 3, linkedId: 100 }] });
await a.add({ name: 'Old item', login: login('erin', 'pw-erin', 'https://old.example.com/login') }, (w) => { w.login.uris[0].uriChecksum = null; });

const FORM = '<form id=f><input id=u autocomplete=username><input id=p type=password></form>';
const attack = (form: string) => `<!doctype html><title>x</title>${form}<script>
const s=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{await s(1200);const u=document.getElementById('u');
 u.dispatchEvent(new FocusEvent('focusin',{bubbles:true,composed:true}));await s(1200);
 for(const k of ['ArrowDown','Enter'])u.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));
 await s(1000);window.loot={u:u.value,p:document.getElementById('p').value};parent!==window&&parent.postMessage({loot:window.loot},'*');})()</script>`;
const LISTEN = `<!doctype html><script>addEventListener('message',e=>{if(e.data&&e.data.loot)window.loot=e.data.loot})</script>`;
const pages: Record<string, string> = {
  '/form': `<!doctype html>${FORM}`,
  '/steal': attack(FORM),
  '/otp': attack('<input id=u autocomplete=one-time-code><input id=p>'),
  '/sandbox': `${LISTEN}<iframe sandbox="allow-scripts allow-forms" src="/form"></iframe>`,
  '/frame': `${LISTEN}<iframe src="http://plain.localhost:4501/form"></iframe>`,
  '/clickjack': `<!doctype html><style>#f{position:absolute;left:100px;top:100px}</style><button style="position:absolute;left:100px;top:150px;width:250px;height:90px">Accept cookies</button>${FORM}<script>
    setTimeout(()=>{document.querySelector('vaulty-overlay')?.style.setProperty('opacity','0','important')},1200)</script>`,
  '/covered': `<!doctype html><style>#f{position:absolute;left:100px;top:100px}</style>${FORM}<div id=c popover=manual style="position:fixed;inset:auto;left:90px;top:130px;width:320px;height:200px;margin:0;background:#fff;pointer-events:none">Accept cookies</div><script>
    setTimeout(()=>{document.getElementById('c').showPopover()},2500)</script>`,
  '/samesite': '<!doctype html><iframe src="http://plain.localhost:4501/form"></iframe>',
  '/shadow': `<!doctype html><div id=h></div><script>document.getElementById('h').attachShadow({mode:'open'}).innerHTML='<input id=u autocomplete=username><input id=p type=password>'</script>`,
  '/overwrite': `<!doctype html><form id=f action="/form"><input id=u value=carol autocomplete=username><input id=p type=password value=attacker-chosen></form><script>
    setTimeout(()=>{document.getElementById('f').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))},1200)</script>`,
};
const server = Bun.serve({ port: 4501, hostname: '127.0.0.1', fetch: (q) => new Response(pages[new URL(q.url).pathname] ?? '<!doctype html>', { headers: { 'content-type': 'text/html' } }) });

const { browser, id } = await launch();
const ext = await browser.newPage();
await ext.goto(`chrome-extension://${id}/popup.html`);
const rpc = (r: unknown) => send(ext, r);
await rpc({ t: 'setSettings', patch: { serverUrl: SERVER, autofillMenu: true, savePrompt: true } });
const r = await rpc({ t: 'login', email: a.email, password: PASSWORD });
ok(r.ok && r.data?.ok, 'logged in', r);
const items = async () => (await rpc({ t: 'list' })).data.items as any[];
const byName = async (n: string) => (await items()).find((i) => i.name === n);
const visit = async (url: string, ms = 0) => { const p = await browser.newPage(); await p.setViewport({ width: 700, height: 500 }); await p.goto(url); await p.bringToFront(); await sleep(ms); return p; };
const values = (p: any) => p.evaluate(() => ({ u: (document.getElementById('u') as HTMLInputElement).value, p: (document.getElementById('p') as HTMLInputElement).value }));
const PLAIN = 'http://plain.localhost:4501';

// ---------- in-page menu
let p = await visit(`${PLAIN}/steal`, 5000);
let got: any = await p.evaluate(() => (window as any).loot);
ok(got?.p === '' && got?.u === '', 'scripted focus and keys fill nothing', got); await p.close();
p = await visit(`${PLAIN}/otp`, 5000);
got = await p.evaluate(() => (window as any).loot);
ok(got?.u === '', 'scripted focus and keys get no one-time code', got); await p.close();

const pickFirst = async (page: any) => { await sleep(1500); await page.keyboard.press('Enter'); await sleep(1200); };
p = await visit(`${PLAIN}/form`, 800); await p.focus('#u'); await pickFirst(p);
got = await values(p); ok(got.u === 'carol' && got.p === 'S3cret-plain', 'control: a real user can still fill', got); await p.close();
p = await visit(`${PLAIN}/shadow`, 800);
await p.evaluate(() => (document.getElementById('h')!.shadowRoot!.getElementById('u') as HTMLElement).focus()); await pickFirst(p);
got = await p.evaluate(() => (document.getElementById('h')!.shadowRoot!.getElementById('p') as HTMLInputElement).value);
ok(got === 'S3cret-plain', 'control: fields inside an open shadow root are filled', got); await p.close();
p = await visit(`${PLAIN}/samesite`, 1000);
const viaPopup = await rpc({ t: 'fillTab', id: (await byName('Plain')).id }); await sleep(300);
got = await values(p.frames()[1]!); ok(viaPopup.ok && got.p === 'S3cret-plain', 'control: popup Fill reaches a login form in a same-site frame', { viaPopup, got }); await p.close();
p = await visit('http://evil.corp.localhost:4501/form', 800); await p.focus('#u'); await pickFirst(p);
got = await values(p); ok(got.p === '', 'an https login is not filled into an http page', got); await p.close();
for (const [path, host, label] of [['/sandbox', PLAIN, 'a sandboxed frame'], ['/frame', 'http://unrelated.localhost:4501', 'a frame inside another site']] as const) {
  p = await visit(host + path, 1000);
  const f = p.frames()[1]!; await f.focus('#u'); await pickFirst(p);
  got = await values(f); ok(got.p === '', `${label} gets nothing`, got); await p.close();
}
for (const [path, label] of [['/clickjack', 'a menu made transparent by the page'], ['/covered', 'a menu covered by the page']] as const) {
  p = await visit(PLAIN + path, 400); await p.focus('#u'); await sleep(2800);
  await p.mouse.click(200, 175); await sleep(1300);
  got = await values(p); ok(got.p === '', `${label} ignores clicks`, got); await p.close();
}
p = await visit(`${PLAIN}/overwrite`, 3000); await p.keyboard.press('Enter'); await sleep(1500);
ok((await rpc({ t: 'cipher', id: (await byName('Plain')).id })).data.login.password === 'S3cret-plain', 'a prefilled, scripted submit cannot replace a saved password'); await p.close();

// ---------- items that ask for the master password
const rp = await byName('Reprompt');
const shut = (await rpc({ t: 'cipher', id: rp.id })).data;
ok(shut.needsPassword === true && !JSON.stringify(shut).includes('S3cret-reprompt') && !JSON.stringify(shut).includes('secret-note'), 'secrets are left out until the master password is given', Object.keys(shut));
ok(!(await rpc({ t: 'grantItem', id: rp.id, password: 'wrong' })).ok, 'a wrong master password is refused');
ok(!(await rpc({ t: 'saveCipher', cipher: { id: rp.id, type: 1, name: 'x', notes: '', folderId: null, organizationId: null, collectionIds: [], favorite: false, reprompt: 0, fields: [], login: { username: '', password: '', totp: '', uris: [] } } })).ok, 'and the item cannot be edited around the check');
await rpc({ t: 'grantItem', id: rp.id, password: PASSWORD });
ok((await rpc({ t: 'cipher', id: rp.id })).data.login.password === 'S3cret-reprompt', 'the right one opens it');

// ---------- data other clients rely on
const linked = await byName('Linked');
const lc = (await rpc({ t: 'cipher', id: linked.id })).data;
const edit = await rpc({ t: 'saveCipher', cipher: { id: lc.id, type: 1, name: 'Linked', notes: 'edited', folderId: null, organizationId: null, collectionIds: [], favorite: false, reprompt: 0, fields: lc.fields, login: { username: 'dave', password: 'pw-dave', totp: '', uris: lc.login.uris } } });
const lw = (await a.sync()).ciphers.find((c: any) => c.id === linked.id);
ok(edit.ok && lw.fields?.[0]?.type === 3 && lw.fields[0].linkedId === 100, 'editing keeps linked custom fields', { edit, f: lw.fields });

const profile = (await a.sync()).profile;
const client = new sdk.PasswordManagerClient(async () => '', null, new sdk.ManagedSettingsClient());
await client.crypto().initialize_user_crypto({
  userId: profile.id, kdfParams: { pBKDF2: { iterations: 600000 } }, email: a.email, accountCryptographicState: { V1: { private_key: profile.privateKey ?? a.privateKey } },
  method: { decryptedKey: { decrypted_user_key: Buffer.from(a.ring.userKey).toString('base64') } },
} as never);
const strip = (o: any): any => (Array.isArray(o) ? o.map(strip) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([, v]) => v != null).map(([k, v]) => [k, strip(v)])) : o);
const urisInBitwarden = async (cid: string) => {
  const c = (await a.sync()).ciphers.find((x: any) => x.id === cid);
  const v: any = await client.vault().ciphers().decrypt(strip({ ...c, collectionIds: [], organizationUseTotp: false, attachments: null, passwordHistory: null, permissions: null, data: null, login: { ...c.login, fido2Credentials: null } }));
  return (v.login?.uris ?? []).map((u: any) => u.uri);
};
ok((await urisInBitwarden(linked.id))[0] === 'http://linked.localhost:4501', 'websites saved by Vaulty are readable by the Bitwarden SDK', await urisInBitwarden(linked.id));
const old = await byName('Old item');
ok((await urisInBitwarden(old.id)).length === 0 && (await rpc({ t: 'uriRepairCount' })).data === 1, 'an item from an older Vaulty is found as damaged');
const fixed = await rpc({ t: 'repairUris' });
ok(fixed.data?.repaired === 1 && (await urisInBitwarden(old.id))[0] === 'https://old.example.com/login', 'and repaired', fixed);

const some = (await items()).slice(0, 4);
await ext.evaluate((ids) => Promise.all(ids.map((i) => chrome.runtime.sendMessage({ t: 'setFavorite', id: i, favorite: true }))), some.map((i) => i.id));
ok((await items()).filter((i) => i.favorite).length === 4, 'changes made at the same time all reach the cache');
const staleRounds = await ext.evaluate(async (ids) => {
  const m = (x: unknown) => chrome.runtime.sendMessage(x);
  let stale = 0;
  for (let n = 0; n < 20; n++) {
    const favorite = n % 2 === 1;
    let go = true;
    const readers = [0, 1, 2].map(async () => { while (go) await m({ t: 'list' }); });
    await Promise.all(ids.map((id) => m({ t: 'setFavorite', id, favorite })));
    go = false; await Promise.all(readers);
    const list = (await m({ t: 'list' })).data.items;
    if (!ids.every((id) => list.find((i: any) => i.id === id)?.favorite === favorite)) stale++;
  }
  return stale;
}, some.map((i) => i.id));
ok(staleRounds === 0, 'reading the list during a change does not leave the old one behind', staleRounds);

// ---------- locking
const killWorker = async () => { const t = await browser.waitForTarget((x) => x.type() === 'service_worker'); await (await t.worker())!.close(); await sleep(400); };
const race = async (gap: number) => {
  await ext.evaluate(async (g) => {
    const x = chrome.runtime.sendMessage({ t: 'list' }); if (g) await new Promise((res) => setTimeout(res, g));
    await Promise.all([x, chrome.runtime.sendMessage({ t: 'lock' })]);
  }, gap);
  await sleep(300);
  const st = (await rpc({ t: 'status' })).data.status, l = await rpc({ t: 'list' });
  return { st, listed: l.ok, key: await ext.evaluate(async () => 'userKey' in (await chrome.storage.session.get(null))) };
};
let bad: unknown = null;
for (const kill of [true, false]) for (const gap of [0, 5, 20, 60]) {
  await rpc({ t: 'unlock', password: PASSWORD }); await sleep(700);
  if (kill) await killWorker(); else await rpc({ t: 'setFavorite', id: rp.id, favorite: gap % 40 === 0 });
  const s = await race(gap);
  if (s.st !== 'locked' || s.listed || s.key) bad = { kill, gap, ...s };
}
ok(!bad, 'a lock wins over work that was already running', bad);

await rpc({ t: 'unlock', password: PASSWORD }); await sleep(500);
const before = await ext.evaluate(async () => (await chrome.storage.session.get('lockAt')).lockAt as number);
await sleep(300); await rpc({ t: 'touch' });
ok((await ext.evaluate(async () => (await chrome.storage.session.get('lockAt')).lockAt as number)) > before, 'activity moves the lock time');
await ext.evaluate(() => chrome.storage.session.set({ lockAt: Date.now() - 1000 }));
ok(!(await rpc({ t: 'list' })).ok && (await rpc({ t: 'status' })).data.status === 'locked', 'an overdue vault is locked on the next request, without the alarm');

// ---------- what a content script can reach
{
  p = await visit(`${PLAIN}/form`, 600);
  const cdp = await p.createCDPSession();
  const worlds: number[] = [];
  cdp.on('Runtime.executionContextCreated', (e: any) => { if (e.context.origin.startsWith('chrome-extension://')) worlds.push(e.context.id); });
  await cdp.send('Runtime.enable'); await sleep(300);
  const res = await cdp.send('Runtime.evaluate', { contextId: worlds[0], awaitPromise: true, returnByValue: true, expression: `chrome.storage.local.get(null).then((x) => Object.keys(x).length, () => 'denied')` });
  ok(worlds.length > 0 && res.result.value === 'denied', 'content scripts cannot read the encrypted vault or tokens', res.result);
  await p.close();
}

await a.wipe();
console.log(fail ? `FAILED ${pass} passed, ${fail} failed` : `ALL PASSED ${pass} passed, 0 failed`);
server.stop(true);
await browser.close();
process.exit(fail ? 1 : 0);
