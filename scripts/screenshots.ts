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
  await page.goto('about:blank');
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

// A page the seeded vault has a login for, so the popup shows its "on this site" state.
const site = await browser.newPage();
await site.setRequestInterception(true);
site.on('request', (q) => void q.respond({ contentType: 'text/html', body: '<title>GitHub</title>' }));
await site.goto('https://github.com/login');
const menu = async (label: string) => { await page.click('button[aria-label=Menu]'); await sleep(300); await (await page.waitForSelector(`xpath///*[@role="menuitem" and contains(., "${label}")]`))!.click(); };
for (const theme of ['light', 'dark'] as const) {
  await site.bringToFront(); await shot('vault', 400, 600, theme); await page.bringToFront();
  await send(page, { t: 'setSettings', patch: { twoPane: true } });
  await site.bringToFront(); await shot('two-panels', 760, 600, theme); await page.bringToFront();
  await send(page, { t: 'setSettings', patch: { twoPane: false } });
  await shot('actions', 400, 600, theme, 'popup.html', async () => { await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control'); });
  await shot('generate', 400, 600, theme, 'popup.html', () => menu('Generator'));
  await shot('settings', 400, 600, theme, 'popup.html', () => menu('Settings'));
  await shot('options', 640, 900, theme, 'options.html');
  await shot('manager', 1200, 760, theme, 'manager.html', async () => { await page.click('[role=option]'); });
  await shot('health', 1200, 760, theme, 'manager.html#/health', async () => { await page.waitForSelector('[data-testid=health-count]', { timeout: 20000 }); });
}
await send(page, { t: 'setSettings', patch: { theme: 'system' } });
await site.bringToFront();
await shot('sidepanel', 360, 700, 'light', 'sidepanel.html');

console.log('errors:', errors.length ? errors : 'none');
await browser.close();
