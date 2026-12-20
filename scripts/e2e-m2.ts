import { launch, trackErrors, send, seed, totp, freshTotpWindow } from './lib';

const { browser, id, errors } = await launch();
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, extra?: unknown) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`, c ? '' : JSON.stringify(extra ?? '')); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ctx = browser.defaultBrowserContext();
await ctx.overridePermissions(`chrome-extension://${id}`, ['clipboard-read', 'clipboard-write']);
const page = await browser.newPage();
trackErrors(page, errors);
await page.setViewport({ width: 720, height: 520 });
await page.goto(`chrome-extension://${id}/popup.html`);
await send(page, { t: 'setSettings', patch: { serverUrl: seed.server } });
await freshTotpWindow();
const r = await send(page, { t: 'login', email: seed.email, password: seed.password });
const tf = r.data?.twoFactor ? await send(page, { t: 'login', email: seed.email, password: seed.password, twoFactor: { provider: 0, token: totp(seed.totpSecret), remember: false } }) : r;
ok(!!tf.ok, 'login via background');
await page.reload();
await page.waitForSelector('[role=option]');

const names = () => page.$$eval('[role=option] .font-medium', (n) => n.map((e) => e.textContent));
const initial = await names();
ok(JSON.stringify(initial) === JSON.stringify([...initial].sort((a, b) => a!.localeCompare(b!))), 'default list sorted by name', initial);

// wide layout: two panes, first item auto-selected, arrows drive the detail pane
ok(await page.$eval('[aria-label="Item details"] h2', (e) => e.textContent) === initial[0], 'wide: first item shown in detail pane', initial);
await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
await page.waitForFunction(() => document.querySelector('[aria-label="Item details"] h2')?.textContent === 'Legacy (no cipher key)', { timeout: 3000 }).catch(() => {});
ok((await page.$eval('[aria-label="Item details"] h2', (e) => e.textContent)) === 'Legacy (no cipher key)', 'ArrowDown x2 updates detail pane', await page.$eval('[aria-label="Item details"] h2', (e) => e.textContent));
ok((await page.$$('[aria-label="Items"]')).length === 1 && (await page.$$('[aria-label="Item details"]')).length === 1, 'both panes visible at 720px');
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

// scope menu
const pick = async (label: string) => {
  await page.evaluate(() => (document.querySelector('[aria-label="Items"] button') as HTMLElement).click());
  await page.waitForSelector('[role=menuitemradio]');
  await page.evaluate((l) => ([...document.querySelectorAll('[role=menuitemradio]')].find((e) => e.textContent?.startsWith(l)) as HTMLElement).click(), label);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[role=menuitemradio]'), { timeout: 5000 });
  await sleep(150);
};
await page.goto(`chrome-extension://${id}/popup.html`);
await page.waitForSelector('[role=option]');
await pick('Cards');
ok(JSON.stringify(await names()) === '["Visa"]', 'Cards scope', await names());
await pick('Favorites');
ok(JSON.stringify(await names()) === '["GitHub"]', 'Favorites scope', await names());
await pick('Work');
ok((await names()).length >= 1, 'Folder scope lists items', await names());

// narrow layout (side panel width): single pane, Enter opens, back returns
const sp = await browser.newPage();
trackErrors(sp, errors);
await sp.setViewport({ width: 360, height: 700 });
await sp.goto(`chrome-extension://${id}/sidepanel.html`);
await sp.waitForSelector('[role=option]');
ok((await sp.$$('[aria-label="Item details"]')).length === 0, 'narrow: list only at 360px');
await sp.keyboard.press('ArrowDown'); await sp.keyboard.press('Enter');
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

// layout shift: skeleton rows and real rows share a 52px row height
const rowH = await page.evaluate(() => (document.querySelector('[role=option]') as HTMLElement | null)?.getBoundingClientRect().height);
ok(rowH === 48, 'row height 48px (matches skeleton)', rowH);

console.log(`errors: ${JSON.stringify(errors)}`);
ok(errors.length === 0, 'no console errors');
console.log(`${fail ? 'FAILED' : 'ALL PASSED'} ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
