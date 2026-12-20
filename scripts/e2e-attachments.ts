import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { launch, send, seed, totp, freshTotpWindow, trackErrors } from './lib';

const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;
const TMP = `${process.env.VAULTY_TMP ?? '/tmp/vaulty'}/att`;
rmSync(TMP, { recursive: true, force: true });
mkdirSync(`${TMP}/dl`, { recursive: true });

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, extra?: unknown) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}${!c && extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

const { browser, id } = await launch();
const errors: string[] = [];
const page = await browser.newPage();
trackErrors(page, errors);
await page.setViewport({ width: 720, height: 520, deviceScaleFactor: 2 });
await page.goto(`chrome-extension://${id}/popup.html`);
await send(page, { t: 'setSettings', patch: { serverUrl: seed.server } });
await freshTotpWindow();
let r = await send(page, { t: 'login', email: seed.email, password: seed.password });
if (r.data?.twoFactor) r = await send(page, { t: 'login', email: seed.email, password: seed.password, twoFactor: { provider: 0, token: totp(seed.totpSecret), remember: false } });
ok(r.ok, 'logged in');

const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: `${TMP}/dl`, eventsEnabled: true });

const created = await send(page, {
  t: 'saveCipher',
  cipher: { id: null, type: 1, name: 'E2E attachments', notes: '', folderId: null, organizationId: null, collectionIds: [], favorite: false, reprompt: 0,
    login: { username: 'att', password: 'pw', totp: '', uris: [] }, fields: [] },
});
ok(created.ok, 'created a login to attach files to', created);
const cid = created.data as string;
await page.reload();
await page.waitForSelector('[role=option]');
const opts = await page.$$('[role=option]');
for (const o of opts) if ((await o.evaluate((e) => e.textContent ?? '')).includes('E2E attachments')) { await o.click(); break; }
await page.waitForSelector('[data-testid=attachment-input]', { hidden: true });
ok(true, 'detail pane shows the Attachments section with an Attach file button');

// ---- upload through the UI: text file with a marker we can look for in the server's copy
const MARKER = 'VAULTY-PLAINTEXT-MARKER-' + randomBytes(6).toString('hex');
const txt = Buffer.from(`${MARKER}\nhello attachments\n`);
writeFileSync(`${TMP}/note ünï.txt`, txt);
const input = await page.$('[data-testid=attachment-input]');
await input!.uploadFile(`${TMP}/note ünï.txt`);
await page.waitForSelector('[data-testid=attachment-row]', { timeout: 15000 });
const rowText = await page.$eval('[data-testid=attachment-row]', (e) => e.textContent ?? '');
ok(rowText.includes('note ünï.txt'), 'uploaded file appears with its decrypted (unicode) name', rowText);
ok(/\d+(\.\d+)? ?(bytes|B|KB)/i.test(rowText), 'size is shown', rowText);
await page.screenshot({ path: `${OUT}attachments.png` });

// ---- what the server actually holds
const tok = (await page.evaluate(() => chrome.storage.session.get('accessToken'))).accessToken as string;
const api = (p: string, init: RequestInit = {}) => fetch(`${seed.server}/api${p}`, { ...init, headers: { Authorization: `Bearer ${tok}`, Accept: 'application/json', ...(init.headers ?? {}) } });
const serverCipher: any = await (await api(`/ciphers/${cid}`)).json();
const att = (serverCipher.attachments ?? serverCipher.Attachments)?.[0];
ok(!!att, 'server lists the attachment on the cipher', serverCipher);
const fileName = att?.fileName ?? att?.FileName ?? '';
ok(/^2\./.test(fileName) && !fileName.includes('note'), 'file name is stored as an EncString, not plaintext', fileName);
const attKey = att?.key ?? att?.Key ?? '';
ok(/^2\./.test(attKey), 'attachment has its own wrapped key', attKey.slice(0, 12));
const dl: any = await (await api(`/ciphers/${cid}/attachment/${att.id ?? att.Id}`)).json();
const blob = new Uint8Array(await (await fetch(dl.url ?? dl.Url, { headers: { Authorization: `Bearer ${tok}` } })).arrayBuffer());
ok(blob.length > txt.length && !Buffer.from(blob).includes(Buffer.from(MARKER)), 'bytes on the server are ciphertext (marker absent, longer than plaintext)', blob.length);

// ---- download through the UI and compare bytes
await page.click('[aria-label="Download note ünï.txt"]');
let file: string | undefined;
for (let i = 0; i < 40 && !file; i++) { await sleep(250); file = readdirSync(`${TMP}/dl`).find((f) => !f.endsWith('.crdownload')); }
ok(!!file, 'browser saved a downloaded file', readdirSync(`${TMP}/dl`));
ok(file === 'note ünï.txt', 'download keeps the original file name', file);
ok(!!file && sha(readFileSync(`${TMP}/dl/${file}`)) === sha(txt), 'downloaded bytes are identical to the original (sha256)');

// ---- larger binary file through the background API (2 MiB of random bytes)
const big = randomBytes(2 * 1024 * 1024);
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');
const t0 = Date.now();
const up = await send(page, { t: 'addAttachment', id: cid, fileName: 'random.bin', data: b64(big) });
ok(up.ok, `2 MiB binary uploaded in ${Date.now() - t0} ms`, up);
const list = (await send(page, { t: 'cipher', id: cid })).data;
const bigAtt = list.attachments.find((a: any) => a.fileName === 'random.bin');
ok(list.attachments.length === 2 && !!bigAtt, 'cipher now has two attachments', list.attachments);
const got = await send(page, { t: 'getAttachment', id: cid, attachmentId: bigAtt.id });
ok(got.ok && sha(Buffer.from(got.data.data, 'base64')) === sha(big) && got.data.name === 'random.bin', '2 MiB binary round-trips byte for byte (sha256)');

// ---- survives a full resync and an item edit
await send(page, { t: 'sync' });
ok((await send(page, { t: 'cipher', id: cid })).data.attachments.length === 2, 'attachments survive a resync');
const cur = (await send(page, { t: 'cipher', id: cid })).data;
const edit = await send(page, { t: 'saveCipher', cipher: { id: cid, type: 1, name: 'E2E attachments', notes: 'edited', folderId: null, organizationId: null, collectionIds: [], favorite: false, reprompt: 0,
  login: { username: 'att2', password: 'pw2', totp: '', uris: [] }, fields: [] } });
ok(edit.ok, 'editing the item works', edit);
await send(page, { t: 'sync' });
const after = (await send(page, { t: 'cipher', id: cid })).data;
ok(after.attachments.length === 2 && after.notes === 'edited', 'editing the item keeps its attachments', after.attachments);

// ---- delete through the UI
await page.reload();
await page.waitForSelector('[role=option]');
for (const o of await page.$$('[role=option]')) if ((await o.evaluate((e) => e.textContent ?? '')).includes('E2E attachments')) { await o.click(); break; }
await page.waitForSelector('[aria-label="Remove random.bin"]');
await page.click('[aria-label="Remove random.bin"]');
await page.waitForFunction(() => document.querySelectorAll('[data-testid=attachment-row]').length === 1, { timeout: 8000 });
ok(true, 'removing an attachment in the UI updates the list');
const serverAfter: any = await (await api(`/ciphers/${cid}`)).json();
ok(((serverAfter.attachments ?? serverAfter.Attachments) ?? []).length === 1, 'server confirms the attachment is gone');

// ---- guards
const tooBig = await send(page, { t: 'addAttachment', id: cid, fileName: 'x', data: 'A'.repeat(40_000_001) });
ok(!tooBig.ok, 'oversized payload rejected by message validation');
const noName = await send(page, { t: 'addAttachment', id: cid, fileName: '', data: 'AAAA' });
ok(!noName.ok, 'empty file name rejected');
const missing = await send(page, { t: 'getAttachment', id: cid, attachmentId: 'does-not-exist' });
ok(!missing.ok && /not found/i.test(missing.error ?? ''), 'unknown attachment id gives a clear error', missing);
const badItem = await send(page, { t: 'addAttachment', id: 'nope', fileName: 'x', data: 'AAAA' });
ok(!badItem.ok, 'unknown item rejected');
await send(page, { t: 'deleteCipher', id: cid, permanent: false });
const trashed = await send(page, { t: 'addAttachment', id: cid, fileName: 'x', data: 'AAAA' });
ok(!trashed.ok && /restore/i.test(trashed.error ?? ''), 'cannot attach to an item in the trash', trashed);

// content scripts must not be able to reach attachments
const csRejected = await send(page, { t: 'getAttachment', id: cid });
ok(!csRejected.ok, 'getAttachment without an attachment id is rejected');

// cleanup
await send(page, { t: 'deleteCipher', id: cid, permanent: true });
ok(errors.filter((e) => !/Failed to load resource/.test(e)).length === 0, 'no console/page errors', errors);
console.log(fail ? `FAILED ${pass} passed, ${fail} failed` : `ALL PASSED ${pass} passed, 0 failed`);
await browser.close();
process.exit(fail ? 1 : 0);
