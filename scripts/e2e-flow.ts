// The daily flow on a big vault: search, keyboard, going back, unsaved edits, toasts and scroll speed.
import { launch, send, trackErrors } from './lib';
import { account, login, PASSWORD, SERVER } from './account';

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, extra?: unknown) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}${!c && extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const COUNT = 684;

const a = await account('e2e-big@vaulty.local');
const have = (await a.sync()).ciphers.length;
if (have !== COUNT) {
  if (have) await a.wipe();
  const ciphers = [];
  for (let i = 0; i < COUNT; i++) ciphers.push(await a.encrypt({ name: `Item ${String(i).padStart(3, '0')}`, login: login(`user${i}@example.com`, `Pw-${i}-${crypto.randomUUID()}`, `https://site${i}.example/login`) }));
  await a.call('POST', '/ciphers/import', { ciphers, folders: [], folderRelationships: [] });
}

const { browser, id, errors } = await launch();
await browser.defaultBrowserContext().overridePermissions(`chrome-extension://${id}`, ['clipboard-read', 'clipboard-write']);
const page = await browser.newPage();
trackErrors(page, errors);
await page.setViewport({ width: 400, height: 600 });
const home = `chrome-extension://${id}/popup.html`;
await page.goto(home);
await send(page, { t: 'setSettings', patch: { serverUrl: SERVER } });
ok((await send(page, { t: 'login', email: a.email, password: PASSWORD })).ok, 'logged in');
await page.reload();
await page.waitForSelector('[role=option]');
const search = 'input[role=combobox]';
const title = () => page.$eval('h2', (e) => e.textContent).catch(() => null);

await page.type(search, 'user123'); await sleep(400);
await page.keyboard.press('Enter'); await page.waitForSelector('h2');
ok((await title()) === 'Item 123', 'type and Enter opens the best match', await title());
await page.keyboard.press('Escape'); await page.waitForSelector(search);
ok((await page.$eval(search, (e) => (e as HTMLInputElement).value)) === 'user123', 'Escape goes back and keeps the search');
await page.keyboard.press('Escape'); await sleep(300);
ok((await page.$eval(search, (e) => (e as HTMLInputElement).value)) === '', 'Escape then clears it');
await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
const activeId = await page.$eval(search, (e) => e.getAttribute('aria-activedescendant'));
ok(!!activeId && (await page.$eval(`#${activeId}`, (e) => e.textContent!)).startsWith('IItem 002'), 'arrow keys highlight and announce a row', activeId);
await page.keyboard.down('Control'); await page.keyboard.press('c'); await page.keyboard.up('Control'); await sleep(500);
ok((await page.evaluate(() => navigator.clipboard.readText())).startsWith('Pw-2-'), 'Ctrl+C copies the highlighted password');
const box = await (await page.$('[data-sonner-toast]'))?.boundingBox();
ok(!!box && Math.abs(box.x + box.width / 2 - 200) < 2, 'toast is centred', box);
if (box) await page.mouse.move(box.x + 30, box.y + 15);
await sleep(4200);
ok(!(await page.$('[data-sonner-toast]')), 'toast leaves on time, even with the pointer over it');

await page.evaluate(() => { document.querySelector('#vault-list')!.scrollTop = 8000; }); await sleep(300);
await page.evaluate(() => (document.querySelectorAll('#vault-list [role=option]')[10] as HTMLElement).click());
await page.click('button[aria-label=Back]'); await page.waitForSelector(search); await sleep(300);
ok(Math.abs((await page.$eval('#vault-list', (e) => e.scrollTop)) - 8000) < 60, 'going back keeps the scroll position', await page.$eval('#vault-list', (e) => e.scrollTop));

await page.emulateCPUThrottling(4);
const m0 = await page.metrics();
const frames = await page.evaluate(async () => {
  const l = document.querySelector('#vault-list')!; l.scrollTop = 0;
  const d: number[] = []; let t = performance.now();
  for (let i = 0; i < 150; i++) { l.scrollTop += 180; await new Promise((r) => requestAnimationFrame(r)); const n = performance.now(); d.push(n - t); t = n; }
  d.sort((x, y) => x - y); return { median: d[75], p95: d[142] };
});
const script = ((await page.metrics()).ScriptDuration! - m0.ScriptDuration!) * 1000 / 150;
await page.emulateCPUThrottling(1);
console.log(`  scroll at 4x slowdown: ${script.toFixed(1)} ms script per frame`, JSON.stringify(frames));
ok(script < 25, 'scrolling stays light on a slow machine', { script, frames });

// full tab: arrows inside the editor belong to the editor
await page.setViewport({ width: 1200, height: 800 }); await page.goto(home.replace('popup', 'manager')); await page.waitForSelector('[role=option]'); await page.click('[role=option]'); await page.waitForSelector('[aria-label="Item details"] h2');
await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Edit'));
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Edit')!.click());
await page.waitForSelector('#f-notes'); await page.type('#f-notes', 'IMPORTANT'); await page.keyboard.press('ArrowDown'); await sleep(300);
ok((await page.$eval('#f-notes', (e) => (e as HTMLTextAreaElement).value).catch(() => null)) === 'IMPORTANT', 'arrow keys in the editor do not leave it');
await page.keyboard.press('Escape'); await sleep(400);
ok(/Discard your changes/.test(await page.evaluate(() => document.body.innerText)), 'leaving a changed form asks first');
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Keep editing')!.click()); await sleep(300);
ok((await page.$eval('#f-notes', (e) => (e as HTMLTextAreaElement).value).catch(() => null)) === 'IMPORTANT', 'and "Keep editing" keeps the text');

await page.goto(home); await page.waitForSelector('[role=option]');
ok((await page.$eval('#vault-list', (e) => e.textContent!)).startsWith('Recent'), 'the login just copied is listed under Recent');
await send(page, { t: 'lock' }); await sleep(600);
ok(/Vault locked/.test(await page.evaluate(() => document.body.innerText)), 'lock shows the lock screen');
ok(errors.length === 0, 'no console errors', errors);
console.log(fail ? `FAILED ${pass} passed, ${fail} failed` : `ALL PASSED ${pass} passed, 0 failed`);
await browser.close();
process.exit(fail ? 1 : 0);
