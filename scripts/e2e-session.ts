import puppeteer from 'puppeteer-core';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

const seed = JSON.parse(readFileSync(new URL('./.seed.json', import.meta.url), 'utf8'));
const ext = new URL('../apps/extension/.output/chrome-mv3', import.meta.url).pathname;

// Independent RFC 6238 generator (node crypto), used to cross-check the server accepts it
function totp(secret: string, t = Date.now()) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret) bits += A.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(Array.from({ length: bits.length >> 3 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2)));
  const ctr = Buffer.alloc(8);
  ctr.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
  const h = createHmac('sha1', key).update(ctr).digest();
  const o = h[19]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: true,
  enableExtensions: [ext],
  args: ['--no-sandbox'],
});
const swTarget = await browser.waitForTarget((t) => t.type() === 'service_worker', { timeout: 15000 });
const id = new URL(swTarget.url()).host;
const page = await browser.newPage();
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(`chrome-extension://${id}/popup.html`);

const send = (req: any) =>
  page.evaluate((r) => chrome.runtime.sendMessage(r), req) as Promise<{ ok: boolean; data?: any; error?: string }>;

let failed = 0;
const check = (name: string, cond: boolean, detail?: unknown) => {
  if (!cond) failed++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`);
};

// clean slate
await send({ t: 'setSettings', patch: { serverUrl: seed.server } });
check('initial status loggedOut', (await send({ t: 'status' })).data.status === 'loggedOut');

// rejects junk and wrong-origin style messages
check('rejects malformed message', (await send({ t: 'nope' })).error === 'bad request');

let r = await send({ t: 'login', email: seed.email, password: 'wrong password' });
check('wrong password rejected', !r.ok, r.error);

r = await send({ t: 'login', email: seed.email, password: seed.password });
check('login without 2FA asks for 2FA', r.ok && r.data.ok === false && r.data.twoFactor.providers.includes(0), r.data?.twoFactor?.providers);

r = await send({ t: 'login', email: seed.email, password: seed.password, twoFactor: { provider: 0, token: '000000' } });
check('bad TOTP rejected', !r.ok || r.data?.ok === false, r.error ?? 'still 2FA');

r = await send({ t: 'login', email: seed.email, password: seed.password, twoFactor: { provider: 0, token: totp(seed.totpSecret), remember: false } });
check('login with TOTP succeeds', r.ok && r.data.ok === true, r.error);
check('status unlocked', (await send({ t: 'status' })).data.status === 'unlocked');

const sum = await send({ t: 'summary' });
check('sync + decrypt (no decrypt failures)', sum.ok && sum.data.failed === 0, sum.data ?? sum.error);

// Nothing sensitive in storage.local
const local = await page.evaluate(() => chrome.storage.local.get(null));
const dump = JSON.stringify(local);
check('master password not in storage.local', !dump.includes(seed.password));
check('encrypted cache present', !!local.sync && !!local.account?.encUserKey);

await send({ t: 'lock' });
check('lock -> locked', (await send({ t: 'status' })).data.status === 'locked');
r = await send({ t: 'list' });
check('vault unreadable while locked', !r.ok, r.error);
const sess = await page.evaluate(() => chrome.storage.session.get(null));
check('userKey cleared from storage.session on lock', !('userKey' in sess));

r = await send({ t: 'unlock', password: 'wrong' });
check('unlock with wrong password rejected', !r.ok, r.error);
r = await send({ t: 'unlock', password: seed.password });
check('unlock with correct password', r.ok);
check('status unlocked again', (await send({ t: 'status' })).data.status === 'unlocked');
const sum2 = await send({ t: 'summary' });
check('vault decrypts after unlock', sum2.ok && sum2.data.failed === 0, sum2.data);

// Lock timeout: 1 minute is the shortest alarm Chrome guarantees, so check the alarm is armed
await send({ t: 'setSettings', patch: { lockTimeoutMin: 1 } });
const alarm = await page.evaluate(() => chrome.alarms.get('vaulty-lock'));
check('lock-timeout alarm armed', !!alarm && alarm.scheduledTime - Date.now() < 61000, alarm && Math.round((alarm.scheduledTime - Date.now()) / 1000) + 's');

await send({ t: 'logout' });
check('logout -> loggedOut', (await send({ t: 'status' })).data.status === 'loggedOut');
const after = await page.evaluate(() => chrome.storage.local.get(null));
check('logout drops cache + account', !after.sync && !after.account);

check('no console/page errors', errors.length === 0, errors);
await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
process.exit(failed ? 1 : 0);
