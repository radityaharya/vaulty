import { launch, trackErrors, send, seed, totp, freshTotpWindow } from './lib';

const { browser, id, errors } = await launch();
const out = (n: string) => new URL(`../docs/screenshots/${n}.png`, import.meta.url).pathname;
const page = await browser.newPage();
trackErrors(page, errors);
await page.setViewport({ width: 720, height: 520, deviceScaleFactor: 2 });
await send(await (async () => { await page.goto(`chrome-extension://${id}/popup.html`); return page; })(), { t: 'setSettings', patch: { serverUrl: seed.server } });
await page.goto(`chrome-extension://${id}/popup.html`);

for (const scheme of ['light', 'dark'] as const) {
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
  await page.reload();
  await page.waitForSelector('#email');
  if (scheme === 'light') await page.screenshot({ path: out('01-login-light') });
}

// real login through the UI, including the 2FA step
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
await page.reload();
await page.type('#email', seed.email);
await page.type('#pw', seed.password);
await page.click('button[type=submit]');
await page.waitForSelector('#code');
await page.screenshot({ path: out('02-2fa-light') });
await freshTotpWindow();
await page.type('#code', totp(seed.totpSecret));
await page.click('button[type=submit]');
await page.waitForSelector('[role=option]', { timeout: 30000 });

for (const scheme of ['light', 'dark'] as const) {
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
  await page.reload();
  await page.waitForSelector('[role=option]');
  await page.screenshot({ path: out(`03-vault-${scheme}`) });
}

// search, then detail shown alongside the list
await page.type('input[role=combobox]', 'git');
await new Promise((r) => setTimeout(r, 300));
console.log('search "git" ->', await page.$$eval('[role=option] .font-medium', (n) => n.map((e) => e.textContent)));
await page.click('[role=option]');
await page.waitForSelector('[aria-label="Item details"] h2');
await page.click('button[aria-label="Show Password"]').catch(() => {});
await page.screenshot({ path: out('04-detail-light') });
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
await new Promise((r) => setTimeout(r, 200));
await page.screenshot({ path: out('04-detail-dark') });
await page.evaluate(() => (document.querySelector('[aria-label="Items"] button') as HTMLElement).click());
await page.waitForSelector('[role=menuitemradio]');
await page.screenshot({ path: out('07-scope-menu-dark') });
await page.keyboard.press('Escape');
await page.evaluate(() => (document.querySelector('button[aria-label=Menu]') as HTMLElement).click());
await page.waitForSelector('[role=menuitemradio]');
await page.screenshot({ path: out('08-main-menu-dark') });
await page.keyboard.press('Escape');
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);

// side panel: same app, different geometry, live state
const sp = await browser.newPage();
trackErrors(sp, errors);
await sp.setViewport({ width: 360, height: 800, deviceScaleFactor: 2 });
await sp.goto(`chrome-extension://${id}/sidepanel.html`);
await sp.waitForSelector('[role=option]');
await sp.screenshot({ path: out('05-sidepanel-light') });
await send(page, { t: 'lock' });
await sp.waitForSelector('input[type=password]', { timeout: 5000 });
console.log('side panel reacted live to lock: yes');
await new Promise((r) => setTimeout(r, 400)); // let the fade-in finish
await sp.screenshot({ path: out('06-sidepanel-locked') });

console.log('errors:', JSON.stringify(errors));
await browser.close();
process.exit(errors.length ? 1 : 0);
