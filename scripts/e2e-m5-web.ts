import { launch, send, seed, totp, freshTotpWindow, trackErrors } from './lib';
const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, extra?: unknown) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}${!c && extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const { browser, id } = await launch();
const errors: string[] = [];
const ext = await browser.newPage();
trackErrors(ext, errors);
await ext.goto(`chrome-extension://${id}/popup.html`);
await send(ext, { t: 'setSettings', patch: { serverUrl: seed.server, passkeys: true } });
await freshTotpWindow();
let r = await send(ext, { t: 'login', email: seed.email, password: seed.password });
if (r.data?.twoFactor) r = await send(ext, { t: 'login', email: seed.email, password: seed.password, twoFactor: { provider: 0, token: totp(seed.totpSecret), remember: false } });
ok(r.ok, 'logged in');

const site = await browser.newPage();
await site.setViewport({ width: 1100, height: 900 });
await site.goto('https://webauthn.io/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await site.waitForSelector('#register-button', { timeout: 30000 });

async function approval(trigger: () => Promise<void>) {
  const wait = browser.waitForTarget((t) => t.url().includes('passkey.html'), { timeout: 15000 });
  await trigger();
  const p = (await (await wait).asPage())!;
  await p.setViewport({ width: 420, height: 580 });
  await p.waitForSelector('[data-testid=pk-origin]', { timeout: 10000 });
  return p;
}
const user = `vaulty${Date.now().toString(36)}`;
await site.type('#input-email', user);

const win = await approval(() => site.click('#register-button'));
ok((await win.$eval('[data-testid=pk-origin]', (e) => e.textContent)) === 'webauthn.io', 'prompt shows webauthn.io');
await win.screenshot({ path: `${OUT}17-passkey-webauthn-io-create.png` });
await win.click('[data-testid=pk-approve]');
await site.waitForFunction(() => /success|registered/i.test(document.body.innerText), { timeout: 15000 }).catch(() => {});
await sleep(1000);
const body1 = await site.evaluate(() => document.body.innerText);
console.log('--- after register:\n' + body1.split('\n').filter((l) => /regist|success|error|fail|credential/i.test(l)).slice(0, 8).join('\n'));
ok(/success/i.test(body1) && !/error|failed/i.test(body1), 'webauthn.io reports registration success', body1.slice(0, 300));
await site.screenshot({ path: `${OUT}18-webauthn-io-registered.png` });

const l = (await send(ext, { t: 'list' })).data;
const made = l.items.find((i: any) => i.name === 'webauthn.io' || i.name.toLowerCase().includes('webauthn'));
ok(!!made, 'login created for webauthn.io', l.items.map((i: any) => i.name).slice(0, 10));
if (made) {
  const c = (await send(ext, { t: 'cipher', id: made.id })).data;
  const f = c.login.fido2Credentials?.find((x: any) => x.userName === user);
  ok(!!f && f.rpId === 'webauthn.io', 'credential with rpId webauthn.io stored on login.fido2Credentials', c.login.fido2Credentials?.map((x: any) => ({ rp: x.rpId, u: x.userName })));

  const win2 = await approval(() => site.click('#login-button'));
  await win2.screenshot({ path: `${OUT}19-passkey-webauthn-io-get.png` });
  await win2.click('[data-testid=pk-approve]');
  await site.waitForFunction(() => /logged in/i.test(document.body.innerText), { timeout: 15000 }).catch(() => {});
  await sleep(1000);
  const body2 = await site.evaluate(() => document.body.innerText);
  console.log('--- after auth:\n' + body2.split('\n').filter((l) => /success|auth|error|fail|logged/i.test(l)).slice(0, 8).join('\n'));
  ok(/You're logged in/i.test(body2), 'webauthn.io shows "You\'re logged in!" after a passkey sign-in', body2.slice(0, 300));
  await site.screenshot({ path: `${OUT}20-webauthn-io-authenticated.png` });

  // Detail view shows the passkey, in the real two-pane popup
  const pop = await browser.newPage();
  await pop.setViewport({ width: 720, height: 520, deviceScaleFactor: 2 });
  await pop.goto(`chrome-extension://${id}/popup.html`);
  await pop.waitForSelector('[role=option]', { timeout: 10000 });
  await pop.type('input[role=combobox]', 'webauthn');
  await sleep(500);
  await pop.click('[role=option]');
  await pop.waitForSelector('[data-testid=passkey-row]', { timeout: 8000 }).catch(() => {});
  const rows = await pop.$$eval('[data-testid=passkey-row]', (r) => r.map((x) => x.textContent));
  ok(rows.length === 1 && /webauthn\.io/.test(rows[0] ?? '') && rows[0]!.includes(user), 'Detail view lists the passkey (account + site)', rows);
  await pop.screenshot({ path: `${OUT}21-passkey-detail.png` });
  await pop.close();

  // editing the login must not drop the passkey
  const full = (await send(ext, { t: 'cipher', id: made.id })).data;
  const ed = await send(ext, { t: 'saveCipher', cipher: {
    id: full.id, type: full.type, name: 'webauthn.io (renamed)', notes: 'edited', folderId: full.folderId, organizationId: full.organizationId,
    collectionIds: full.collectionIds, favorite: full.favorite, reprompt: full.reprompt,
    login: { username: full.login.username, password: 'pw-after-edit', totp: full.login.totp, uris: full.login.uris.map((u: any) => ({ uri: u.uri, match: u.match })) },
    fields: [],
  } });
  ok(ed.ok, 'edit of a login that has a passkey saves', ed);
  await send(ext, { t: 'sync' });
  const after = (await send(ext, { t: 'cipher', id: made.id })).data;
  ok(after.name === 'webauthn.io (renamed)' && after.login.fido2Credentials.length === 1 && after.login.fido2Credentials[0].credentialId === f!.credentialId, 'passkey survives an edit + resync', after.login.fido2Credentials);
  await send(ext, { t: 'deleteCipher', id: made.id, permanent: true });
}
console.log(fail ? `FAILED ${pass}/${pass + fail}` : `ALL PASSED ${pass}`);
await browser.close();
process.exit(fail ? 1 : 0);
