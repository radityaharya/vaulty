// Second-factor login e2e against a throwaway Vaultwarden on :8081 (scripts/tf-reset.sh).
// Real server-side verification for: YubiKey (mock Yubico validation API), email (SMTP sink), WebAuthn (CDP virtual authenticator),
// recovery code, and remember-this-device. Duo is NOT covered here (needs a Duo tenant); see the end of the file.
import puppeteer, { type Page } from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { EXT, trackErrors, send } from './lib';
import { startSmtp, startYubico, yubiOtp } from './mocks';
import { adminLogin, api, authHash, registerWebauthn, tf, uvt } from './tf-setup';

const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, extra?: unknown) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}${!c && extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const KEY_ID = 'ccccccbtdfgh';
const yubico = startYubico('c2VjcmV0c2VjcmV0c2VjcmV0c2U=');
const smtp = startSmtp();

// ---- enable every method on the server, using one admin token obtained before any 2FA exists
await adminLogin();
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', headless: true, enableExtensions: [EXT], args: ['--no-sandbox', '--ignore-certificate-errors'] });
const sw = await browser.waitForTarget((t) => t.type() === 'service_worker', { timeout: 15000 });
const extId = new URL(sw.url()).host;
const errors: string[] = [];

const setup = await browser.newPage();
await setup.goto(`${tf.server}/alive`);
const cdp0 = await setup.createCDPSession();
await cdp0.send('WebAuthn.enable');
const { authenticatorId } = await cdp0.send('WebAuthn.addVirtualAuthenticator', {
  options: { protocol: 'ctap2', transport: 'usb', hasResidentKey: false, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
});
let r = await api('PUT', '/two-factor/yubikey', { key1: yubiOtp(KEY_ID, 1), key2: '', key3: '', key4: '', key5: '', nfc: false, userVerificationToken: await uvt('yubikey') });
ok(r.status === 200, 'server accepted a YubiKey (validated against the mock Yubico API)', r.text.slice(0, 200));
const mails0 = smtp.mails.length;
r = await api('POST', '/two-factor/send-email', { email: tf.email, userVerificationToken: await uvt('email') });
for (let i = 0; i < 40 && smtp.mails.length === mails0; i++) await sleep(250);
console.log('  send-email', r.status, 'mails', smtp.mails.length - mails0, 'code', smtp.lastCode(tf.email));
r = await api('PUT', '/two-factor/email', { email: tf.email, token: smtp.lastCode(tf.email), userVerificationToken: await uvt('email') });
ok(r.status === 200, 'server accepted email 2FA (code read from the SMTP sink)', r.text.slice(0, 200));
r = await registerWebauthn(setup);
ok(r.status === 200, 'server accepted a WebAuthn credential from a virtual authenticator', r.text.slice(0, 200));
const recovery: string = (await api('POST', '/two-factor/get-recover', { masterPasswordHash: authHash })).json.code;
ok(/^[A-Z2-7]{32}$/.test(recovery), 'recovery code fetched');
const creds = (await cdp0.send('WebAuthn.getCredentials', { authenticatorId })).credentials;
ok(creds.length === 1, 'virtual authenticator holds the credential', creds.length);
await setup.close();

// ---- the extension
const page = await browser.newPage();
trackErrors(page, errors);
await page.setViewport({ width: 720, height: 520, deviceScaleFactor: 2 });
await page.goto(`chrome-extension://${extId}/popup.html`);
await send(page, { t: 'setSettings', patch: { serverUrl: tf.server } });

const reset = async () => {
  await send(page, { t: 'logout' });
  await page.evaluate(() => chrome.storage.local.remove('rememberTokens'));
  await page.reload();
  await page.waitForSelector('#email');
};
const startLogin = async () => {
  await page.click('#email', { clickCount: 3 });
  await page.type('#email', tf.email);
  await page.type('#pw', tf.password);
  await page.keyboard.press('Enter');
  await page.waitForSelector('[role=alert], #code, [data-testid=tf-launch]', { timeout: 20000 });
};
// Other methods are offered as "Use <method>" links under the Verify button.
const LINK: Record<string, string> = { Email: 'use email', YubiKey: 'use yubikey', 'Security key': 'use security key', 'Recovery code': 'use a recovery code' };
const pickMethod = async (label: string) => {
  const want = LINK[label] ?? label.toLowerCase();
  const clicked = await page.evaluate((l) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim().toLowerCase() === l && !x.disabled);
    b?.click(); return !!b;
  }, want);
  await sleep(150);
  return clicked;
};
const unlocked = async (ms = 20000) => {
  for (let t = 0; t < ms; t += 250) { if ((await send(page, { t: 'list' })).ok) return true; await sleep(250); }
  return false;
};
const typeCode = async (code: string) => { await page.type('#code', code); await page.keyboard.press('Enter'); };

// 1. providers offered
await startLogin();
const labels = await page.$$eval('button', (bs) => bs.map((b) => b.textContent?.trim()));
ok(labels.includes('Email me a code') && ['use yubikey', 'use security key', 'use a recovery code'].every((l) => labels.map((x) => x?.toLowerCase()).includes(l)), 'login offers Email, YubiKey, Security key and Recovery code', labels);
await page.screenshot({ path: `${OUT}two-factor-methods.png` });

// 2. YubiKey: wrong first, then right
ok(await pickMethod('YubiKey'), 'YubiKey tab is selectable');
await typeCode('ccccccbtdfghxxxxxxxxxxxxxxxxxxxxxxxxxxxx');
await page.waitForSelector('[role=alert]', { timeout: 15000 });
const badMsg = await page.$eval('[role=alert]', (e) => e.textContent ?? '');
ok(!(await send(page, { t: 'list' })).ok && badMsg.length > 0, 'a bad YubiKey OTP is rejected by the server', badMsg);
await pickMethod('YubiKey');
await page.$eval('#code', (e) => ((e as HTMLInputElement).value = ''));
await page.click('#code', { clickCount: 3 });
await page.screenshot({ path: `${OUT}two-factor-yubikey.png` });
await typeCode(yubiOtp(KEY_ID, 2));
ok(await unlocked(), 'valid YubiKey OTP unlocks the vault');
const replay = yubiOtp(KEY_ID, 2);
await reset();
await startLogin();
await pickMethod('YubiKey');
await typeCode(replay);
await page.waitForSelector('[role=alert]', { timeout: 15000 });
ok(!(await send(page, { t: 'list' })).ok, 'replaying a used YubiKey OTP is refused');

// 3. email
await reset();
await startLogin();
await pickMethod('Email');
const before = smtp.mails.length;
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /email me a code/i.test(b.textContent ?? ''))?.click());
for (let i = 0; i < 30 && smtp.mails.length === before; i++) await sleep(200);
ok(smtp.mails.length > before, 'Email me a code makes the server send mail');
await page.waitForSelector('#code');
await typeCode(smtp.lastCode(tf.email) ?? '000000');
ok(await unlocked(), 'emailed code unlocks the vault');

// 4. remember device
await reset();
await startLogin();
await pickMethod('YubiKey');
await typeCode(yubiOtp(KEY_ID, 3));
ok(await unlocked(), 'login with "Remember this device" on');
const stored = await page.evaluate(() => chrome.storage.local.get('rememberTokens'));
ok(Object.keys(stored.rememberTokens ?? {}).length === 1, 'a remember-device token is stored (per email)');
await send(page, { t: 'logout' });
await page.reload();
await page.waitForSelector('#email');
const kept = await page.evaluate(() => chrome.storage.local.get('rememberTokens'));
ok(Object.keys(kept.rememberTokens ?? {}).length === 1, 'the remember token survives logout');
await page.click('#email', { clickCount: 3 });
await page.type('#email', tf.email);
await page.type('#pw', tf.password);
await page.keyboard.press('Enter');
ok(await unlocked(), 'next login skips 2FA entirely using the remembered device');
await send(page, { t: 'logout' });
await page.evaluate((e) => chrome.storage.local.set({ rememberTokens: { [e]: 'stale-token' } }), tf.email);
await page.reload();
await page.waitForSelector('#email');
await startLogin();
ok(await page.$('#code') !== null || (await page.$('[data-testid=tf-launch]')) !== null, 'a stale remember token falls back to the 2FA prompt');
const cleared = await page.evaluate(() => chrome.storage.local.get('rememberTokens'));
ok(!Object.keys(cleared.rememberTokens ?? {}).length, 'the stale remember token is discarded');

// 5. WebAuthn through the real connector page in the twofactor window
await reset();
await startLogin();
browser.on('targetcreated', async (t) => {
  if (t.type() !== 'page' || !t.url().includes('twofactor.html')) return;
  const p = await t.page();
  if (!p) return;
  const c = await p.createCDPSession();
  await c.send('WebAuthn.enable');
  const a = await c.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'usb', hasResidentKey: false, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  for (const cr of creds) await c.send('WebAuthn.addCredential', { authenticatorId: a.authenticatorId, credential: cr });
});
const launched = await pickMethod('Security key');
ok(launched, 'Security key tab is selectable');
await page.screenshot({ path: `${OUT}two-factor-security-key.png` });
await page.click('[data-testid=tf-launch]');
const waUnlocked = await unlocked(15000);
if (!waUnlocked) {
  const tfPage = (await browser.pages()).find((p) => p.url().includes('twofactor.html'));
  console.log('  twofactor window:', tfPage ? await tfPage.$eval('body', (b) => b.innerText.slice(0, 200)).catch(() => '?') : 'closed');
  console.log('  iframe', await tfPage?.$eval('iframe', (e) => (e as HTMLIFrameElement).src + ' allow=' + e.getAttribute('allow')).catch(() => 'no iframe element'));
  for (const f of tfPage?.frames() ?? []) console.log('  frame', f.url().slice(0, 140), (await f.evaluate(() => document.body.innerText.slice(0, 200)).catch((e) => 'ERR ' + e.message)));
}
ok(waUnlocked, 'WebAuthn: security key assertion verified by the server unlocks the vault');

// 6. recovery code (last: using it makes Vaultwarden disable every 2FA method on the account)
await reset();
await startLogin();
ok(await pickMethod('Recovery code'), 'Recovery code is offered even though the server does not list it');
await typeCode(recovery);
ok(await unlocked(), 'recovery code unlocks the vault');
await send(page, { t: 'logout' });
await page.evaluate(() => chrome.storage.local.remove('rememberTokens'));
await page.reload();
await page.waitForSelector('#email');
await page.type('#email', tf.email);
await page.type('#pw', tf.password);
await page.keyboard.press('Enter');
ok(await unlocked(), 'after the recovery code the account has no 2FA left (server behaviour), login goes straight in');


// ---- no console errors
const real = errors.filter((e) => !/Failed to load resource|status of 4\d\d/.test(e));
ok(real.length === 0, 'no console/page errors', real);

console.log('NOT COVERED: Duo (needs a Duo tenant). Only its token-extraction and URL validation logic is unit-checked in test-core.');
console.log(fail ? `FAILED ${pass} passed, ${fail} failed` : `ALL PASSED ${pass} passed, 0 failed`);
yubico.stop(); smtp.stop();
await browser.close();
process.exit(fail ? 1 : 0);
