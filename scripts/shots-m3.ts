import { launch, send, seed, totp, freshTotpWindow } from './lib';
const { browser, id } = await launch();
const page = await browser.newPage();
await page.setViewport({ width: 720, height: 520 });
await page.goto(`chrome-extension://${id}/popup.html`);
await send(page, { t: 'setSettings', patch: { serverUrl: seed.server } });
await freshTotpWindow();
const r = await send(page, { t: 'login', email: seed.email, password: seed.password });
if (r.data?.twoFactor) await send(page, { t: 'login', email: seed.email, password: seed.password, twoFactor: { provider: 0, token: totp(seed.totpSecret), remember: false } });
const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;
const shot = (n: string) => page.screenshot({ path: `${OUT}${n}.png` });
for (const theme of ['light', 'dark'] as const) {
  await send(page, { t: 'setSettings', patch: { theme } });
  await page.goto(`chrome-extension://${id}/popup.html`);
  await page.waitForSelector('[role=option]');
  for (const o of await page.$$('[role=option]')) if ((await o.evaluate((e) => e.textContent ?? '')).includes('GitHub')) { await o.click(); break; }
  await page.waitForSelector('[data-testid=totp-code]');
  await shot(`09-totp-${theme}`);
  await page.click('button[aria-label="New item"]');
  await (await page.waitForSelector('xpath///*[@role="menuitem" and contains(., "Login")]'))!.click();
  await page.waitForSelector('#f-name');
  await page.type('#f-name', 'Example');
  await shot(`10-editor-${theme}`);
  await page.click('button[aria-label="Generate password"]');
  await page.waitForSelector('[data-testid=generated]');
  await new Promise((r) => setTimeout(r, 400));
  await page.evaluate(() => document.querySelector('[role=group][aria-label="Password generator"]')?.scrollIntoView({ block: 'center' }));
  await shot(`11-generator-${theme}`);
}
await browser.close();
