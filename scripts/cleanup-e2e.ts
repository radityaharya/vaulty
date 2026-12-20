import { launch, send, seed, totp, freshTotpWindow } from './lib';
const { browser, id } = await launch();
const page = await browser.newPage();
await page.goto(`chrome-extension://${id}/popup.html`);
await send(page, { t: 'setSettings', patch: { serverUrl: seed.server } });
await freshTotpWindow();
const r = await send(page, { t: 'login', email: seed.email, password: seed.password });
if (r.data?.twoFactor) await send(page, { t: 'login', email: seed.email, password: seed.password, twoFactor: { provider: 0, token: totp(seed.totpSecret), remember: false } });
const listed = await send(page, { t: 'list' });
if (!listed.ok) { console.log('nothing to clean (vault not unlocked)'); await browser.close(); process.exit(0); }
const l = listed.data;
console.log(l.items.map((i: any) => `${i.name} deleted=${i.deletedDate ?? i.deleted}`), l.folders.map((f: any) => f.name));
const stale = l.items.filter((i: any) => /^E2E/.test(i.name));
for (const i of stale) console.log('cleanup', i.name, (await send(page, { t: 'deleteCipher', id: i.id, permanent: true })).ok);
for (const f of l.folders.filter((f: any) => /^E2E/.test(f.name))) console.log('cleanup folder', (await send(page, { t: 'deleteFolder', id: f.id })).ok);
await browser.close();
