import { launch, trackErrors, send, seed, totp, freshTotpWindow } from './lib';

const { browser, id, errors } = await launch();
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, extra?: unknown) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`, c ? '' : JSON.stringify(extra ?? '')); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ctx = browser.defaultBrowserContext();
await ctx.overridePermissions(`chrome-extension://${id}`, ['clipboard-read', 'clipboard-write']);
const page = await browser.newPage();
trackErrors(page, errors);
await page.setViewport({ width: 400, height: 600 });
await page.goto(`chrome-extension://${id}/popup.html`);
await send(page, { t: 'setSettings', patch: { serverUrl: seed.server } });
await freshTotpWindow();
const r = await send(page, { t: 'login', email: seed.email, password: seed.password });
const tf = r.data?.twoFactor ? await send(page, { t: 'login', email: seed.email, password: seed.password, twoFactor: { provider: 0, token: totp(seed.totpSecret), remember: false } }) : r;
ok(!!tf.ok, 'login via background');
await page.reload();
await page.waitForSelector('[role=option]');

const names = () => page.$$eval('#vault-list [data-testid=row-name]', (n) => n.map((e) => e.textContent));
const active = () => page.$eval('[role=option][aria-selected=true] [data-testid=row-name]', (e) => e.textContent).catch(() => null);
const chord = async (...k: string[]) => { for (const x of k.slice(0, -1)) await page.keyboard.down(x as any); await page.keyboard.press(k.at(-1) as any); for (const x of k.slice(0, -1).reverse()) await page.keyboard.up(x as any); };
const appMenu = async (label: string) => { await page.click('button[aria-label=Menu]'); const h = await page.waitForSelector(`xpath///*[@role="menuitem" and contains(., "${label}")]`); await sleep(250); await h!.click(); };
const initial = await names();
ok(JSON.stringify(initial) === JSON.stringify([...initial].sort((a, b) => a!.localeCompare(b!))), 'default list sorted by name', initial);

// keyboard: the first item is ready, arrows move, Right opens, Left goes back to the same place
ok((await active()) === initial[0], 'first item is highlighted', await active());
await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
ok((await active()) === initial[2], 'ArrowDown x2 highlights the third item', await active());
await page.keyboard.press('ArrowRight'); await page.waitForSelector('h2');
ok((await page.$eval('h2', (e) => e.textContent)) === initial[2], 'Right opens it');
await page.keyboard.press('ArrowLeft'); await page.waitForSelector('[role=option]'); await sleep(300);
ok((await active()) === initial[2], 'Left goes back to the same item', await active());
await chord('Control', 'k'); await page.waitForSelector('[role=menu]'); await sleep(250);
const actions = await page.$$eval('[role=menu] [role=menuitem]', (n) => n.map((e) => e.textContent));
ok(actions.some((a) => a!.startsWith('Copy password')) && actions.some((a) => a!.startsWith('Move to trash')), 'Ctrl+K lists what can be done', actions);
await page.keyboard.press('Escape'); await sleep(400);
ok(!(await page.$('[role=menu]')) && (await page.evaluate(() => document.activeElement?.getAttribute('role'))) === 'combobox', 'Escape closes the actions and returns to search');
await page.type('input[role=combobox]', 'github'); await sleep(300);
const codeBefore = totp(seed.totpSecret);
await chord('Control', 'Alt', 'c'); await sleep(500);
ok([codeBefore, totp(seed.totpSecret)].includes(await page.evaluate(() => navigator.clipboard.readText())), 'Ctrl+Alt+C copies the one-time code');
await page.keyboard.press('Escape'); await sleep(200);
await page.type('input[role=combobox]', 'legacy'); await sleep(300); await page.keyboard.press('Enter');
await page.waitForSelector('button[aria-label="Show Password"]');

// reveal + copy password
await page.click('button[aria-label="Show Password"]');
const pw = await page.evaluate(() => [...document.querySelectorAll('div')].find((d) => d.className.includes('font-mono'))?.textContent);
ok(!!pw && !/•/.test(pw), 'password reveals on toggle', pw);
await page.click('button[aria-label="Copy Password"]');
await sleep(300);
const clip = await page.evaluate(() => navigator.clipboard.readText());
ok(clip === pw, 'copy puts password on clipboard', { clip, pw });

// clipboard auto-clear via offscreen doc (shortened to 2s)
await page.evaluate(() => chrome.runtime.sendMessage({ t: 'clipboardClear', sec: 2 }));
await sleep(3500);
const sw = await browser.waitForTarget((t) => t.type() === 'service_worker');
const has = await (await sw.worker())!.evaluate(() => chrome.offscreen.hasDocument());
ok(has, 'offscreen document created for clipboard clear');
await page.bringToFront();
const after = await page.evaluate(() => navigator.clipboard.readText()).catch((e) => `ERR ${e}`);
ok(after.trim() === '', 'clipboard cleared after delay', after);

// search + no-match empty state
await page.keyboard.press('Escape'); // no-op on detail
await page.goto(`chrome-extension://${id}/popup.html`);
await page.waitForSelector('input[role=combobox]');
await page.type('input[role=combobox]', 'zzzzqq');
await sleep(300);
ok((await page.$$('[role=option]')).length === 0 && /No matches/.test(await page.$eval('#vault-list', (e) => e.textContent ?? '')), 'empty search state');

// filter: shown as a token in the search field; searching inside one still finds the rest
const pick = async (label: string) => {
  await page.click('button[aria-label="Choose what to show"]');
  const h = await page.waitForSelector(`xpath///*[@role="menuitemradio" and starts-with(., "${label}")]`);
  await sleep(250); await h!.click(); await page.keyboard.press('Escape'); await sleep(350);
};
await page.goto(`chrome-extension://${id}/popup.html`);
await page.waitForSelector('[role=option]');
ok((await page.$eval('#vault-list', (e) => e.textContent!)).startsWith('Recent') && (await names())[0] === 'GitHub', 'items used lately come first', await names());
await pick('Cards');
ok(JSON.stringify(await names()) === '["Visa"]', 'Cards filter', await names());
await page.focus('input[role=combobox]'); await page.type('input[role=combobox]', 'github'); await sleep(300);
ok(/Everywhere else/.test(await page.$eval('#vault-list', (e) => e.textContent!)) && (await names()).includes('GitHub'), 'search inside a filter also finds the rest');
await page.keyboard.press('Escape'); await sleep(200); await page.keyboard.press('Backspace'); await sleep(300);
ok(!(await page.$('button[aria-label^="Remove filter"]')) && (await names()).length > 1, 'Backspace removes the filter');
await pick('Favorites');
ok(JSON.stringify(await names()) === '["GitHub"]', 'Favorites filter', await names());
await page.click('button[aria-label="Remove filter Favorites"]'); await sleep(200);

// generator and full tab from the menu
await appMenu('Generator'); await page.waitForSelector('[data-testid=generated]');
await page.keyboard.press('Escape'); await page.waitForSelector('[role=option]');
ok(true, 'generator opens from the menu, Escape goes back');
await appMenu('Password health');
const tab = await browser.waitForTarget((t) => t.url().includes('/manager.html#/health'), { timeout: 5000 }).then((t) => t.page());
await tab!.waitForSelector('[data-testid=health-count]', { timeout: 20000 });
ok((await tab!.$$('nav[aria-label=Sections]')).length === 1 && !(await tab!.$('[data-testid=health-score]')), 'health opens in the full tab and leads with a count');
await tab!.close(); await page.bringToFront();

// a site with a saved login: it comes first and Enter would fill it
const siteTab = await browser.newPage();
await siteTab.setRequestInterception(true);
siteTab.on('request', (q) => void q.respond({ contentType: 'text/html', body: '<title>x</title>' }));
await siteTab.goto('https://github.com/login'); await siteTab.bringToFront();
await page.goto(`chrome-extension://${id}/sidepanel.html`);
await page.waitForSelector('#vault-list', { timeout: 5000 });
const hero = await page.waitForFunction(() => document.querySelector('[role=option][aria-selected=true]')?.textContent?.includes('github.com'), { timeout: 5000, polling: 200 }).then(() => true, () => false);
ok(hero && /Fill/.test(await page.$eval('section[aria-label=Items] > footer', (e) => e.textContent!)), 'login for the open site comes first, ready to fill', await page.evaluate(() => document.body.innerText.slice(0, 300)));
await siteTab.close(); await page.bringToFront();
await page.goto(`chrome-extension://${id}/popup.html`); await page.waitForSelector('[role=option]');

// narrow layout (side panel width): single pane, Enter opens, back returns
const sp = await browser.newPage();
trackErrors(sp, errors);
await sp.setViewport({ width: 360, height: 700 });
await sp.goto(`chrome-extension://${id}/sidepanel.html`);
await sp.waitForSelector('[role=option]');
ok((await sp.$$('[aria-label="Item details"]')).length === 0, 'narrow: list only at 360px');
await sp.bringToFront(); await sp.keyboard.press('ArrowDown'); await sp.keyboard.press('Enter');
await sp.waitForSelector('h2');
ok((await sp.$$('[aria-label="Items"]')).length === 0, 'narrow: Enter opens detail full-width');
await sp.click('button[aria-label=Back]');
await sp.waitForSelector('[role=option]');
ok(true, 'narrow: back returns to list');
await sp.close();
await page.bringToFront();

// popup / side panel setting reaches Chrome
await send(page, { t: 'setSettings', patch: { surface: 'sidepanel' } });
await sleep(500);
const beh = await (await sw.worker())!.evaluate(async () => ({ b: await chrome.sidePanel.getPanelBehavior(), p: await chrome.action.getPopup({}) }));
ok(beh.b.openPanelOnActionClick === true && beh.p === '', 'surface=sidepanel: toolbar opens side panel, popup disabled', beh);
await send(page, { t: 'setSettings', patch: { surface: 'popup' } });
await sleep(500);
const beh2 = await (await sw.worker())!.evaluate(async () => ({ b: await chrome.sidePanel.getPanelBehavior(), p: await chrome.action.getPopup({}) }));
ok(beh2.b.openPanelOnActionClick === false && /popup\.html$/.test(beh2.p), 'surface=popup restores popup', beh2);

// row height is fixed
const rowH = await page.evaluate(() => (document.querySelector('[role=option]') as HTMLElement | null)?.getBoundingClientRect().height);
ok(rowH === 52, 'row height 52px (matches skeleton)', rowH);

// two panels, switched on from the menu
await page.keyboard.press('Escape');
await appMenu('Two panels'); await page.setViewport({ width: 760, height: 600 });
await page.waitForSelector('[aria-label="Item details"] h2');
const right = () => page.$eval('[aria-label="Item details"] h2', (e) => e.textContent).catch(() => null);
const shows = async (name: string | null) => { for (let i = 0; i < 20 && (await right()) !== name; i++) await sleep(100); return (await right()) === name; };
ok((await page.evaluate(() => document.body.offsetWidth)) === 760 && !!(await page.$('[aria-label="Items"]')), 'two panels: 760px, list and item together');
const footer = await page.evaluate(async () => {
  const { syncedAt } = await chrome.storage.local.get('syncedAt');
  await chrome.storage.local.set({ syncedAt: Date.now() - 59 * 60_000 });
  await chrome.storage.session.set({ syncedAt: Date.now() });
  await new Promise((r) => setTimeout(r, 500));
  const f = document.querySelector('[aria-label="Items"] footer')!, edge = f.getBoundingClientRect().right;
  const out = { text: f.textContent, over: [...f.querySelectorAll('button, kbd')].filter((e) => e.getBoundingClientRect().right > edge).length };
  await chrome.storage.local.set({ syncedAt });
  await chrome.storage.session.set({ syncedAt: Date.now() });
  return out;
});
ok(footer.over === 0 && /59 min/.test(footer.text ?? ''), 'two panels: the footer buttons fit beside a long sync time', footer);
ok(await shows(await active()), 'two panels: shows the highlighted item', [await right(), await active()]);
await page.focus('input[role=combobox]'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
ok(await shows(await active()), 'two panels: arrows change the item', [await right(), await active()]);
const inDetail = () => page.evaluate(() => document.activeElement?.hasAttribute('data-detail'));
await page.keyboard.press('ArrowRight'); await sleep(200);
const went = await inDetail(); await page.keyboard.press('ArrowLeft'); await sleep(200);
ok(!!went && !(await inDetail()), 'two panels: Right enters the item, Left returns to search');
await page.type('input[role=combobox]', 'visa');
ok(await shows('Visa'), 'two panels: search shows the best match', await right());
await chord('Control', 'k'); await sleep(400);
ok((await page.$$('[role=menu]')).length === 1, 'two panels: Ctrl+K opens one menu');
await page.keyboard.press('Escape'); await sleep(400);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Edit')!.click());
await page.waitForSelector('#f-name');
ok(!!(await page.$('#vault-list')), 'two panels: the list stays while editing');
await page.click('button[aria-label=Cancel]');
ok(await shows('Visa'), 'two panels: cancel returns to the item');
await page.reload(); await page.waitForSelector('[aria-label="Item details"] h2');
ok(true, 'two panels: remembered');
await appMenu('One panel'); await sleep(400);
ok(!(await page.$('[aria-label="Item details"]')) && (await page.evaluate(() => document.body.offsetWidth)) === 400, 'one panel again');

console.log(`errors: ${JSON.stringify(errors)}`);
ok(errors.length === 0, 'no console errors');
console.log(`${fail ? 'FAILED' : 'ALL PASSED'} ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
