// Captures the main surfaces in light and dark into docs/screenshots. Needs the local test server and `bun run build`.
import { mkdirSync } from 'node:fs';
import { launch, seed, send, totp, freshTotpWindow, trackErrors } from './lib';

const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const { browser, id, errors } = await launch();
const page = await browser.newPage();
trackErrors(page, errors);
await page.goto(`chrome-extension://${id}/popup.html`);
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);

const shot = async (name: string, w: number, h: number, theme: 'light' | 'dark', path = 'popup.html', after?: () => Promise<void>) => {
  await send(page, { t: 'setSettings', patch: { theme } });
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await page.goto(`chrome-extension://${id}/${path}`);
  await sleep(700);
  await after?.();
  await sleep(300);
  await page.screenshot({ path: `${OUT}${name}-${theme}.png` });
};

// logged out -> login screen
const st = await send(page, { t: 'status' });
if (st.data?.status === 'loggedOut') {
  await shot('login', 400, 600, 'light');
  await shot('login', 400, 600, 'dark');
  await freshTotpWindow();
  await page.type('#email', seed.email);
  await page.type('#pw', seed.password);
  await page.keyboard.press('Enter');
  await page.waitForSelector('#code', { timeout: 20000 });
  await sleep(400);
  await page.screenshot({ path: `${OUT}two-factor-dark.png` });
  await page.type('#code', totp(seed.totpSecret));
  await sleep(2500);
}

for (const theme of ['light', 'dark'] as const) {
  await send(page, { t: 'setSettings', patch: { twoPane: false } });
  await shot('vault', 400, 600, theme);
  await shot('generate', 400, 600, theme, 'popup.html', async () => { await page.click('nav[aria-label=Sections] button:nth-child(2)'); });
  await shot('health', 400, 600, theme, 'popup.html', async () => { await page.click('nav[aria-label=Sections] button:nth-child(3)'); });
  await shot('settings', 400, 600, theme, 'popup.html', async () => { await page.click('nav[aria-label=Sections] button:nth-child(4)'); });
  await shot('options', 640, 900, theme, 'options.html');
}
await send(page, { t: 'setSettings', patch: { twoPane: true } });
for (const theme of ['light', 'dark'] as const) await shot('wide', 760, 600, theme);
await send(page, { t: 'setSettings', patch: { twoPane: false, theme: 'system' } });
await shot('sidepanel', 360, 700, 'light', 'sidepanel.html');

console.log('errors:', errors.length ? errors : 'none');
await browser.close();
