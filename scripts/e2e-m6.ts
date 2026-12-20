import { readFileSync, existsSync } from 'node:fs';
import { launch, send, seed, totp, freshTotpWindow, trackErrors, EXT } from './lib';

const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, extra?: unknown) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}${!c && extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- manifest + icons
const manifest = JSON.parse(readFileSync(`${EXT}/manifest.json`, 'utf8'));
ok(!!manifest.options_ui?.page || !!manifest.options_page, 'manifest declares the options page', manifest.options_ui);
ok(Object.keys(manifest.icons ?? {}).length === 5 && Object.values<string>(manifest.icons).every((p) => existsSync(`${EXT}/${p}`)), 'manifest icons exist on disk', manifest.icons);
ok(!existsSync(`${EXT}/wxt.svg`), 'default WXT logo is gone');

const { browser, id } = await launch();
const errors: string[] = [];
const ext = await browser.newPage();
trackErrors(ext, errors);
await ext.goto(`chrome-extension://${id}/popup.html`);

// ---- logged out: server URL editable and validated
const opt = await browser.newPage();
trackErrors(opt, errors);
await opt.setViewport({ width: 900, height: 1100, deviceScaleFactor: 2 });
await opt.goto(`chrome-extension://${id}/options.html`);
await opt.waitForSelector('#server');
ok(await opt.$eval('#server', (e: any) => !e.disabled), 'logged out: server URL is editable');

const bad = await send(ext, { t: 'setSettings', patch: { serverUrl: 'ftp://nope' } });
ok(!bad.ok && /https/.test(bad.error ?? ''), 'rejects a non-http(s) server URL', bad);
const bad2 = await send(ext, { t: 'setSettings', patch: { serverUrl: 'http://vault.example.com' } });
ok(!bad2.ok, 'rejects plain http for a non-local host', bad2);
const bad3 = await send(ext, { t: 'setSettings', patch: { serverUrl: 'not a url' } });
ok(!bad3.ok, 'rejects a malformed server URL', bad3);

const setServer = async (v: string) => {
  await opt.focus('#server');
  await opt.keyboard.down('Control'); await opt.keyboard.press('KeyA'); await opt.keyboard.up('Control');
  await opt.keyboard.type(v);
  await opt.keyboard.press('Enter');
  await sleep(500);
};
await setServer('http://127.0.0.1:8080/');
ok((await send(ext, { t: 'getSettings' })).data.serverUrl === 'http://127.0.0.1:8080', 'saving normalises the URL (trailing slash dropped) and persists it', (await send(ext, { t: 'getSettings' })).data.serverUrl);
await setServer('https://vault.example.com/api/');
ok((await send(ext, { t: 'getSettings' })).data.serverUrl === 'https://vault.example.com/api', 'a path prefix is kept, its trailing slash dropped', (await send(ext, { t: 'getSettings' })).data.serverUrl);
await setServer(seed.server);
ok((await send(ext, { t: 'getSettings' })).data.serverUrl === seed.server, 'server URL restored to the test server');
await opt.focus('#server');
await opt.keyboard.down('Control'); await opt.keyboard.press('KeyA'); await opt.keyboard.up('Control');
await opt.keyboard.type('ftp://x'); await opt.keyboard.press('Enter'); await sleep(400);
ok(await opt.$eval('[role=alert]', (e) => /https/.test(e.textContent ?? '')).catch(() => false), 'invalid URL shows an inline error in the form');
await setServer(seed.server);
await sleep(200);

// ---- toggles and segmented controls write through to storage
const settings = async () => (await send(ext, { t: 'getSettings' })).data;
await opt.click('[role=switch][aria-label="Lock when the computer is idle"]'); await sleep(250);
const idle0 = (await settings()).lockOnIdle;
await opt.click('[role=switch][aria-label="Lock when the computer is idle"]'); await sleep(250);
ok((await settings()).lockOnIdle !== idle0, 'idle-lock switch persists');
await opt.click('[role=switch][aria-label=Passkeys]'); await sleep(250);
const pk = (await settings()).passkeys;
ok(pk === false, 'passkeys switch persists (off)');
await opt.click('[role=switch][aria-label=Passkeys]'); await sleep(250);
ok((await settings()).passkeys === true, 'passkeys switch persists (on)');
await opt.click('[role=radiogroup][aria-label="Lock timeout"] [role=radio]:nth-child(2)'); await sleep(250);
ok((await settings()).lockTimeoutMin === 5, 'lock timeout segment persists (5 min)', await settings());
await opt.click('[role=radiogroup][aria-label="Clipboard clear"] [role=radio]:nth-child(1)'); await sleep(250);
ok((await settings()).clipboardClearSec === 10, 'clipboard-clear segment persists (10 s)');
await opt.click('[role=radiogroup][aria-label="Toolbar surface"] [role=radio]:nth-child(2)'); await sleep(250);
ok((await settings()).surface === 'sidepanel', 'toolbar surface setting persists (side panel)');
await opt.click('[role=radiogroup][aria-label="Toolbar surface"] [role=radio]:nth-child(1)'); await sleep(250);
await opt.click('[role=radiogroup][aria-label="Theme"] [role=radio]:nth-child(3)'); await sleep(300);
ok(await opt.evaluate(() => document.documentElement.classList.contains('dark')), 'manual dark theme applies on the options page immediately');
await opt.screenshot({ path: `${OUT}22-options-dark.png` });
await opt.click('[role=radiogroup][aria-label="Theme"] [role=radio]:nth-child(2)'); await sleep(300);
ok(await opt.evaluate(() => !document.documentElement.classList.contains('dark')), 'manual light theme applies');
await opt.screenshot({ path: `${OUT}22-options-light.png` });
const sc = await opt.$$eval('kbd', (k) => k.map((x) => x.textContent));
ok(sc.length >= 1, 'shortcuts are listed from chrome.commands', sc);
await opt.click('[role=radiogroup][aria-label="Lock timeout"] [role=radio]:nth-child(3)');

// ---- logged in: server locked, log out available
await freshTotpWindow();
let r = await send(ext, { t: 'login', email: seed.email, password: seed.password });
if (r.data?.twoFactor) r = await send(ext, { t: 'login', email: seed.email, password: seed.password, twoFactor: { provider: 0, token: totp(seed.totpSecret), remember: false } });
ok(r.ok, 'logged in');
await sleep(600);
ok(await opt.$eval('#server', (e: any) => e.disabled), 'logged in: server URL is locked');
const sw = await send(ext, { t: 'setSettings', patch: { serverUrl: 'https://evil.example.com' } });
ok(!sw.ok && /Log out/.test(sw.error ?? ''), 'background refuses a server change while logged in', sw);
ok((await settings()).serverUrl === seed.server, 'server URL unchanged');

// ---- settings page keyboard operable: radios are real buttons reachable by Tab
await opt.focus('[role=switch][aria-label="Lock when the computer is idle"]');
await opt.keyboard.press('Space'); await sleep(200);
await opt.keyboard.press('Space'); await sleep(200);
ok((await settings()).lockOnIdle === true, 'switch toggles via keyboard (Space twice returns to the start value)');
const unlabeled = await opt.$$eval('[role=switch],[role=radio]', (els) => els.filter((e) => !(e.getAttribute('aria-label') || e.textContent?.trim())).length);
ok(unlabeled === 0, 'options page: every switch and radio has an accessible name', unlabeled);

// ---- a11y basics on the auth screens: every input has a label, every button a name
await send(ext, { t: 'lock' });
const lockedPage = await browser.newPage();
await lockedPage.setViewport({ width: 720, height: 520, deviceScaleFactor: 2 });
await lockedPage.goto(`chrome-extension://${id}/popup.html`);
await lockedPage.waitForSelector('input[type=password]');
const unnamed = await lockedPage.$$eval('button,input', (els) => els.filter((e: any) => !(e.getAttribute('aria-label') || e.textContent?.trim() || e.labels?.length || e.placeholder)).length);
ok(unnamed === 0, 'locked screen: all controls have an accessible name', unnamed);
await send(ext, { t: 'setSettings', patch: { theme: 'system' } });
await lockedPage.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
await sleep(300);
ok(await lockedPage.evaluate(() => document.documentElement.classList.contains('dark')), 'system theme follows prefers-color-scheme: dark');
await lockedPage.screenshot({ path: `${OUT}23-unlock-dark.png` });
await lockedPage.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
await sleep(300);
ok(await lockedPage.evaluate(() => !document.documentElement.classList.contains('dark')), 'and back to light');
await lockedPage.screenshot({ path: `${OUT}23-unlock-light.png` });
ok((await lockedPage.$eval('[data-testid=auth-subtitle]', (e) => e.textContent)) === seed.email, 'unlock screen shows the account email');

// ---- the lock-timeout alarm really fires (unpacked extensions have no minimum alarm delay)
await send(ext, { t: 'setSettings', patch: { lockTimeoutMin: 0.1, lockOnIdle: false } });
await send(ext, { t: 'unlock', password: seed.password });
ok((await send(ext, { t: 'status' })).data.status === 'unlocked', 'unlocked before the timeout test');
await sleep(3000);
ok((await send(ext, { t: 'status' })).data.status === 'unlocked', 'still unlocked 3 s into a 6 s timeout');
await send(ext, { t: 'touch' }); // activity restarts the countdown
await sleep(4500);
ok((await send(ext, { t: 'status' })).data.status === 'unlocked', 'activity (touch) restarts the countdown: still unlocked 7.5 s after unlock');
await sleep(4500);
const after = (await send(ext, { t: 'status' })).data.status;
ok(after === 'locked', 'lock-timeout alarm fired: vault locked itself after inactivity', after);
const sess = await ext.evaluate(() => chrome.storage.session.get(null));
ok(!sess.userKey, 'user key is gone from storage.session after the timeout', Object.keys(sess));
await send(ext, { t: 'setSettings', patch: { lockTimeoutMin: 15, lockOnIdle: true } });

// reset to a known state for other suites
await send(ext, { t: 'setSettings', patch: { lockTimeoutMin: 15, clipboardClearSec: 30, theme: 'light', surface: 'popup', lockOnIdle: true } });

ok(errors.filter((e) => !/Failed to load resource/.test(e)).length === 0, 'no console/page errors', errors);
console.log(fail ? `FAILED ${pass} passed, ${fail} failed` : `ALL PASSED ${pass} passed, 0 failed`);
await browser.close();
process.exit(fail ? 1 : 0);
