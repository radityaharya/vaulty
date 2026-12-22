import type { Browser, Page } from 'puppeteer-core';
import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { launch, send, seed, totp, freshTotpWindow, trackErrors } from './lib';
import { writeFileSync } from 'node:fs';

const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, extra?: unknown) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}${!c && extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- a minimal relying party that verifies everything server-side
const PORT = 4201, RP_ID = 'localhost', ORIGIN = `http://localhost:${PORT}`;
const state = { challenge: '', creds: new Map<string, { publicKey: Uint8Array; counter: number }>(), userId: '' , lastCounter: -1 };
const HTML = `<!doctype html><meta charset=utf-8><title>RP</title><body><button id=reg>Register</button><button id=auth>Sign in</button><pre id=out></pre><script>
const b64u=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
const u8=s=>{s=s.replace(/-/g,'+').replace(/_/g,'/');return Uint8Array.from(atob(s.padEnd(s.length+(4-s.length%4)%4,'=')),c=>c.charCodeAt(0))};
const post=(p,b)=>fetch(p,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}).then(r=>r.json());
window.run=async(kind,over={})=>{
  try{
    if(kind==='reg'){
      const o=await (await fetch('/reg-options')).json();
      const cred=await navigator.credentials.create({publicKey:{...o,challenge:u8(o.challenge),user:{...o.user,id:u8(o.user.id)},excludeCredentials:(o.excludeCredentials||[]).map(c=>({...c,id:u8(c.id)})),...over}});
      const r=await post('/reg-verify',{id:cred.id,rawId:b64u(cred.rawId),type:cred.type,clientExtensionResults:cred.getClientExtensionResults(),response:{clientDataJSON:b64u(cred.response.clientDataJSON),attestationObject:b64u(cred.response.attestationObject),transports:cred.response.getTransports?.()},toJSONok:typeof cred.toJSON==='function'&&!!cred.toJSON().response});
      return {verified:r.verified,err:r.err,isPKC:cred instanceof PublicKeyCredential,isAtt:cred.response instanceof AuthenticatorAttestationResponse,pk:!!cred.response.getPublicKey()};
    }
    const o=await (await fetch('/auth-options')).json();
    const cred=await navigator.credentials.get({publicKey:{...o,challenge:u8(o.challenge),allowCredentials:(o.allowCredentials||[]).map(c=>({...c,id:u8(c.id)})),...over}});
    const r=await post('/auth-verify',{id:cred.id,rawId:b64u(cred.rawId),type:cred.type,clientExtensionResults:{},response:{clientDataJSON:b64u(cred.response.clientDataJSON),authenticatorData:b64u(cred.response.authenticatorData),signature:b64u(cred.response.signature),userHandle:cred.response.userHandle&&b64u(cred.response.userHandle)}});
    return {verified:r.verified,err:r.err,isPKC:cred instanceof PublicKeyCredential,isAsr:cred.response instanceof AuthenticatorAssertionResponse};
  }catch(e){return {error:e.name,message:e.message}}
};</script>`;
const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
const server = Bun.serve({
  port: PORT, hostname: '127.0.0.1',
  async fetch(req) {
    const p = new URL(req.url).pathname;
    if (p === '/reg-options') {
      const o = await generateRegistrationOptions({ rpName: 'E2E Passkey RP', rpID: RP_ID, userName: 'alice@example.com', userDisplayName: 'Alice', attestationType: 'none',
        authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
        excludeCredentials: [...state.creds.keys()].map((id) => ({ id })) });
      state.challenge = o.challenge; state.userId = o.user.id;
      return json(o);
    }
    if (p === '/reg-verify') {
      const b: any = await req.json();
      try {
        const v = await verifyRegistrationResponse({ response: b, expectedChallenge: state.challenge, expectedOrigin: ORIGIN, expectedRPID: RP_ID });
        if (v.verified) state.creds.set(v.registrationInfo!.credential.id, { publicKey: v.registrationInfo!.credential.publicKey, counter: 0 });
        return json({ verified: v.verified, toJSONok: b.toJSONok });
      } catch (e) { return json({ verified: false, err: String(e) }); }
    }
    if (p === '/auth-options') {
      const o = await generateAuthenticationOptions({ rpID: RP_ID, userVerification: 'preferred' });
      state.challenge = o.challenge; return json(o);
    }
    if (p === '/auth-verify') {
      const b: any = await req.json();
      const c = state.creds.get(b.id);
      if (!c) return json({ verified: false, err: 'unknown credential ' + b.id });
      try {
        const v = await verifyAuthenticationResponse({ response: b, expectedChallenge: state.challenge, expectedOrigin: ORIGIN, expectedRPID: RP_ID, credential: { id: b.id, publicKey: c.publicKey, counter: c.counter } });
        return json({ verified: v.verified });
      } catch (e) { return json({ verified: false, err: String(e) }); }
    }
    return new Response(HTML, { headers: { 'content-type': 'text/html' } });
  },
});

// ---------------------------------------------------------------- extension
const { browser, id } = await launch();
const errors: string[] = [];
const ext = await browser.newPage();
trackErrors(ext, errors);
await ext.goto(`chrome-extension://${id}/popup.html`);
await send(ext, { t: 'setSettings', patch: { serverUrl: seed.server, passkeys: true, theme: 'light' } });
await freshTotpWindow();
let r = await send(ext, { t: 'login', email: seed.email, password: seed.password });
if (r.data?.twoFactor) r = await send(ext, { t: 'login', email: seed.email, password: seed.password, twoFactor: { provider: 0, token: totp(seed.totpSecret), remember: false } });
ok(r.ok, 'logged in');

const cleanup = async () => {
  const l = (await send(ext, { t: 'list' })).data;
  for (const i of l.items.filter((i: any) => /^E2E/.test(i.name))) await send(ext, { t: 'deleteCipher', id: i.id, permanent: true });
};
await cleanup();

async function approvalWindow(b: Browser, trigger: () => void): Promise<Page> {
  const wait = b.waitForTarget((t) => t.url().includes('passkey.html'), { timeout: 10000 });
  trigger();
  const t = await wait;
  const p = (await t.asPage())!;
  await p.setViewport({ width: 420, height: 580 });
  await p.waitForSelector('[data-testid=pk-origin], form', { timeout: 8000 });
  await sleep(800); // the window ignores input for a moment after opening
  return p;
}

const site = await browser.newPage();
trackErrors(site, errors);
await site.goto(ORIGIN + '/');
await sleep(500);
const hooked = await site.evaluate(() => !navigator.credentials.create.toString().includes('[native code]'));
ok(hooked, 'navigator.credentials is overridden in the page (MAIN world)');

// ---------- 1. create: choose "Create a new login"
{
  let result: any;
  const win = await approvalWindow(browser, () => { void site.evaluate(() => (window as any).run('reg')).then((x) => (result = x)); });
  ok((await win.$eval('[data-testid=pk-origin]', (e) => e.textContent)) === 'localhost', 'approval window shows the relying party');
  ok((await win.$eval('[data-testid=pk-full-origin]', (e) => e.textContent)) === ORIGIN, 'approval window shows the requesting origin');
  await win.screenshot({ path: `${OUT}passkey-save.png` });
  await win.click('[data-testid=pk-approve]');
  for (let i = 0; i < 100 && !result; i++) await sleep(100);
  ok(result?.verified === true, 'relying party verified the registration server-side', result);
  ok(result?.isPKC && result?.isAtt && result?.pk, 'page receives real PublicKeyCredential / AuthenticatorAttestationResponse objects', result);

  await sleep(800);
  const l = (await send(ext, { t: 'list' })).data;
  const made = l.items.find((i: any) => i.name === 'E2E Passkey RP');
  ok(!!made, 'a login named after the RP was created', l.items.map((i: any) => i.name));
  if (made) {
    const c = (await send(ext, { t: 'cipher', id: made.id })).data;
    const f = c.login.fido2Credentials?.[0];
    ok(c.login.fido2Credentials.length === 1 && f.rpId === 'localhost' && f.userName === 'alice@example.com', 'credential stored on login.fido2Credentials', f && { ...f, keyValue: '<redacted>' });
    ok(f?.keyAlgorithm === 'ECDSA' && f?.keyCurve === 'P-256' && f?.discoverable === 'true' && f?.counter === '0', 'stored with Bitwarden field format (ECDSA/P-256, discoverable)', f);
    ok(c.login.uris[0].uri === ORIGIN, 'login URI is the site origin', c.login.uris);
    // the credential must be encrypted on the server, i.e. round-trips through a fresh sync
    await send(ext, { t: 'sync' });
    const c2 = (await send(ext, { t: 'cipher', id: made.id })).data;
    ok(c2.login.fido2Credentials[0]?.credentialId === f.credentialId, 'passkey survives a fresh sync from the server');
  }
}

// ---------- 2. get: sign in with the stored passkey
{
  let result: any;
  const win = await approvalWindow(browser, () => { void site.evaluate(() => (window as any).run('auth')).then((x) => (result = x)); });
  const choices = await win.$$('[data-testid=pk-choice]');
  ok(choices.length === 1, 'approval window lists exactly the passkeys for this site', choices.length);
  await win.screenshot({ path: `${OUT}passkey-sign-in.png` });
  await win.keyboard.press('Enter').catch(() => {}); // keyboard-first: Enter approves; the window closes on keydown so the keyup hits a closed target
  for (let i = 0; i < 100 && !result; i++) await sleep(100);
  ok(result?.verified === true, 'relying party verified the assertion signature server-side', result);
  ok(result?.isPKC && result?.isAsr, 'page receives real PublicKeyCredential / AuthenticatorAssertionResponse objects', result);
}

// ---------- 3. second registration for the same account reuses the passkey list (excludeCredentials)
{
  let res: any;
  const win = await approvalWindow(browser, () => { void site.evaluate(() => (window as any).run('reg')).then((x) => (res = x)); });
  ok(!!(await win.$('[data-testid=pk-existing]')) && !(await win.$('[data-testid=pk-choice]')), 'registering again opens a window that says there already is a passkey');
  await win.screenshot({ path: `${OUT}passkey-exists.png` });
  await win.click('[data-testid=pk-approve]').catch(() => {});
  for (let i = 0; i < 60 && !res; i++) await sleep(100);
  ok(res?.error === 'InvalidStateError', 'excludeCredentials honoured: registering the same passkey again is refused', res);
}

// ---------- 4. cancel
{
  let result: any;
  const win = await approvalWindow(browser, () => { void site.evaluate(() => (window as any).run('auth')).then((x) => (result = x)); });
  await win.keyboard.press('Escape').catch(() => {});
  for (let i = 0; i < 60 && !result; i++) await sleep(100);
  ok(result?.error === 'NotAllowedError', 'cancel gives the page a NotAllowedError', result);
}
{
  const before = browser.targets().filter((t) => t.url().includes('passkey.html')).length;
  const res = await site.evaluate(() => (window as any).run('auth'));
  ok(res?.error === 'NotAllowedError' && before === 0, 'a page cannot reopen the window right after a refusal', res);
  await sleep(3200);
}
// closing the window is a cancel too
{
  let result: any;
  const win = await approvalWindow(browser, () => { void site.evaluate(() => (window as any).run('auth')).then((x) => (result = x)); });
  await win.close();
  for (let i = 0; i < 60 && !result; i++) await sleep(100);
  ok(result?.error === 'NotAllowedError', 'closing the window is also a NotAllowedError', result);
}

// ---------- 5. page aborts via AbortSignal
{
  await sleep(3200);
  const res = await site.evaluate(async () => {
    const c = new AbortController();
    const o = await (await fetch('/auth-options')).json();
    const p = navigator.credentials.get({ publicKey: { challenge: new Uint8Array(32), rpId: 'localhost' }, signal: c.signal }).then(() => 'resolved', (e) => (e.name === 'AbortError' ? e.name : `${e.name}: ${e.message}`));
    setTimeout(() => c.abort(), 700);
    return p;
  });
  ok(res === 'AbortError', 'AbortSignal rejects with AbortError', res);
  await sleep(500);
  const open = browser.targets().filter((t) => t.url().includes('passkey.html'));
  ok(open.length === 0, 'abort closes the approval window', open.map((t) => t.url()));
}

// ---------- 6. security: wrong rpId, non-WebAuthn calls pass through
{
  const res = await site.evaluate(async () => {
    try { await navigator.credentials.create({ publicKey: { rp: { id: 'example.com', name: 'x' }, user: { id: new Uint8Array(4), name: 'a', displayName: 'a' }, challenge: new Uint8Array(8), pubKeyCredParams: [{ type: 'public-key', alg: -7 }] } }); return 'resolved'; }
    catch (e: any) { return e.name; }
  });
  ok(res === 'SecurityError', 'rpId that is not the page host is rejected (SecurityError)', res);
  const pw = await site.evaluate(async () => { try { const c = await navigator.credentials.get({ password: true } as any); return String(c); } catch (e: any) { return e.name; } });
  ok(pw !== 'TypeError', 'non-WebAuthn credential calls fall through to the browser', pw);
}

// ---------- 7. a site that requires verification gets a real one
{
  await sleep(3200);
  await ext.evaluate(() => chrome.storage.session.set({ verifiedAt: 0 })); // as if the vault was unlocked long ago
  let result: any;
  const win = await approvalWindow(browser, () => { void site.evaluate(() => (window as any).run('auth', { userVerification: 'required' })).then((x) => (result = x)); });
  await win.click('[data-testid=pk-approve]');
  const gate = await win.waitForSelector('[data-testid=password-gate] input', { timeout: 5000 }).catch(() => null);
  ok(!!gate, 'userVerification "required" asks for the master password');
  await gate?.type(seed.password);
  await win.keyboard.press('Enter').catch(() => {});
  for (let i = 0; i < 100 && !result; i++) await sleep(100);
  ok(result?.verified === true, 'and then signs in', result);
}

// ---------- 8. locked vault: window asks to unlock, then lists the passkey
{
  await send(ext, { t: 'lock' });
  let result: any;
  const win = await approvalWindow(browser, () => { void site.evaluate(() => (window as any).run('auth')).then((x) => (result = x)); });
  await win.waitForSelector('input[type=password]', { timeout: 8000 });
  ok(true, 'locked vault: approval window shows the unlock form');
  await win.screenshot({ path: `${OUT}passkey-locked.png` });
  await win.type('input[type=password]', seed.password);
  await win.keyboard.press('Enter');
  await win.waitForSelector('[data-testid=pk-choice]', { timeout: 15000 });
  await sleep(800);
  await win.click('[data-testid=pk-approve]');
  for (let i = 0; i < 100 && !result; i++) await sleep(100);
  ok(result?.verified === true, 'unlock in the window, then sign in: verified server-side', result);
}

// ---------- 9. setting off => untouched, falls through to the browser
{
  const available = () => site.evaluate(() => PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  const on = await available();
  await send(ext, { t: 'setSettings', patch: { passkeys: false } });
  const off = await available();
  ok(on && !off, 'the page is told a platform authenticator exists only while Vaulty handles passkeys', { on, off });
  const res = await site.evaluate(async () => {
    const c = new AbortController(); setTimeout(() => c.abort(), 1500);
    return navigator.credentials.get({ publicKey: { challenge: new Uint8Array(8), rpId: 'localhost' }, signal: c.signal }).then(() => 'resolved', (e) => e.name);
  });
  await sleep(300);
  const open = browser.targets().filter((t) => t.url().includes('passkey.html'));
  ok(open.length === 0, 'with passkeys disabled no Vaulty window opens (request goes to the browser)', { res, open: open.length });
  await send(ext, { t: 'setSettings', patch: { passkeys: true } });
}

ok(errors.filter((e) => !/Failed to load resource|NotAllowedError|AbortError|InvalidStateError|SecurityError|WebAuthn|webauthn/.test(e)).length === 0, 'no unexpected console/page errors', errors);
await cleanup();
console.log(fail ? `FAILED ${pass} passed, ${fail} failed` : `ALL PASSED ${pass} passed, 0 failed`);
server.stop(true);
await browser.close();
process.exit(fail ? 1 : 0);
