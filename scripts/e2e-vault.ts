import { launch, trackErrors, send, seed, totp, freshTotpWindow, pick } from './lib';

const { browser, id, errors } = await launch();
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, extra?: unknown) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`, c ? '' : JSON.stringify(extra ?? '')); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const page = await browser.newPage();
trackErrors(page, errors);
await page.setViewport({ width: 1200, height: 800 });
await page.goto(`chrome-extension://${id}/manager.html`);
await send(page, { t: 'setSettings', patch: { serverUrl: seed.server } });
await freshTotpWindow();
const r = await send(page, { t: 'login', email: seed.email, password: seed.password });
const tf = r.data?.twoFactor ? await send(page, { t: 'login', email: seed.email, password: seed.password, twoFactor: { provider: 0, token: totp(seed.totpSecret), remember: false } }) : r;
ok(!!tf.ok, 'login via background');
await page.reload();
await page.waitForSelector('[role=option]');

const titles = () => page.$$eval('#vault-list [data-testid=row-name]', (n) => n.map((e) => e.textContent ?? ''));
const detailTitle = () => page.$eval('[aria-label="Item details"] h2', (e) => e.textContent).catch(() => null);
const sheet = async (label: string) => {
  await page.click('button[aria-label="New item"]');
  const h = await page.waitForSelector(`xpath///div[@role="dialog"]//button[contains(., "${label}")]`, { timeout: 3000 });
  await h!.click();
};
const show = async (label: string) => { await page.waitForFunction(() => !document.querySelector('[role=dialog], [role=menu]'), { timeout: 5000 }).catch(() => {}); await sleep(250); await page.click(`nav[aria-label=Sections] button[aria-label="${label}"]`); await sleep(300); };
const folderMenu = async (label: string) => { await sleep(300); await page.click('button[aria-label="Folder actions"]'); await menuItem(label); };
const menuItem = async (label: string) => {
  const h = await page.waitForSelector(`xpath///*[@role="menuitem" and contains(., "${label}")]`, { timeout: 3000 });
  await h!.click();
};
const typeInto = async (sel: string, text: string) => { await page.focus(sel); await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control'); await page.keyboard.press('Backspace'); await page.type(sel, text); };
const clickBtn = async (text: string) => { const h = await page.waitForSelector(`xpath///button[normalize-space(.)="${text}"]`, { timeout: 3000 }); await h!.click(); };
const toastSeen = (re: RegExp) => page.waitForFunction((s) => new RegExp(s).test(document.body.textContent ?? ''), { timeout: 4000 }, re.source).then(() => true, () => false);

// ---------- TOTP: countdown ring and code vs independent generator ----------
const gh = (await page.$$('[role=option]'));
for (const o of gh) if ((await o.evaluate((e) => e.textContent ?? '')).includes('GitHub')) { await o.click(); break; }
await page.waitForSelector('[data-testid=totp-code]');
const before = Date.now();
const shown = (await page.$eval('[data-testid=totp-code]', (e) => e.textContent ?? '')).replace(/\s/g, '');
const expected = totp(seed.totpSecret, before);
const expected2 = totp(seed.totpSecret, Date.now());
ok(shown === expected || shown === expected2, `UI TOTP ${shown} matches independent generator`, { shown, expected, expected2 });
ok(!!(await page.$('[data-testid=totp-ring]')), 'TOTP countdown ring rendered');
const label = await page.$eval('[data-testid=totp-ring]', (e) => e.getAttribute('aria-label'));
ok(/^\d+ seconds left$/.test(label ?? ''), 'ring exposes seconds left to AT', label);
// rollover: wait for the next window and check the code changes to the new expected value
const waitMs = 30000 - (Date.now() % 30000) + 1500;
console.log(`  (waiting ${Math.round(waitMs / 1000)}s for TOTP rollover)`);
await sleep(waitMs);
const rolled = (await page.$eval('[data-testid=totp-code]', (e) => e.textContent ?? '')).replace(/\s/g, '');
ok(rolled === totp(seed.totpSecret) && rolled !== shown, 'code refreshes at rollover and matches generator', { rolled, shown });

// ---------- generator ----------
await page.keyboard.press('Escape');
await sheet('Login');
await page.waitForSelector('#f-name');
ok(/New login/.test(await page.$eval('h2', (e) => e.textContent ?? '')), 'New login editor opens');
await page.click('button[aria-label="Generate password"]');
await page.waitForSelector('[data-testid=generated]');
await page.waitForFunction(() => (document.querySelector('[data-testid=generated]')?.textContent ?? '').length >= 20);
const g1 = await page.$eval('[data-testid=generated]', (e) => e.textContent ?? '');
ok(g1.length === 20 && /[A-Z]/.test(g1) && /[a-z]/.test(g1) && /\d/.test(g1), 'generator default password (20 chars, mixed)', g1);
await page.click('button[aria-label="Regenerate"]'); await sleep(250);
ok((await page.$eval('[data-testid=generated]', (e) => e.textContent)) !== g1, 'regenerate changes password');
await clickBtn('passphrase'); await sleep(250);
const pp = await page.$eval('[data-testid=generated]', (e) => e.textContent ?? '');
ok(pp.split('-').length === 4, 'passphrase mode yields 4 words', pp);
await clickBtn('password'); await sleep(250);

// ---------- create login ----------
await clickBtn('Use');
const used = await page.$eval('#f-pass', (e) => (e as HTMLInputElement).value);
ok(used.length === 20, 'Use fills the password field', used);
ok(await page.waitForFunction(() => /20 chars/.test(document.querySelector('label[for=f-pass]')?.parentElement?.textContent ?? ''), { timeout: 5000 }).then(() => true, () => false), 'the editor rates the new password');
await typeInto('#f-name', 'E2E Login');
await typeInto('#f-user', 'e2e@example.com');
await typeInto('#f-totp', 'JBSWY3DPEHPK3PXP');
await page.type('input[aria-label="Website 1"]', 'https://e2e.example.com');
await clickBtn('Save');
await page.waitForFunction(() => document.querySelector('[aria-label="Item details"] h2')?.textContent === 'E2E Login', { timeout: 8000 }).catch(() => {});
ok((await detailTitle()) === 'E2E Login', 'created login shows in detail pane', await detailTitle());
ok((await titles()).includes('E2E Login'), 'created login appears in list');
let list = await send(page, { t: 'list' });
const created = list.data.items.find((i: any) => i.name === 'E2E Login');
ok(!!created, 'background list has new login');
const totpShown = (await page.waitForSelector('[data-testid=totp-code]').then((h) => h!.evaluate((e) => e.textContent ?? ''))).replace(/\s/g, '');
ok(totpShown === totp('JBSWY3DPEHPK3PXP'), 'new login TOTP matches independent generator', totpShown);

// confirm the server really has it: force a fresh sync from the server and read back
await send(page, { t: 'sync' });
const full = await send(page, { t: 'cipher', id: created.id });
ok(full.data?.login?.username === 'e2e@example.com' && full.data.login.password === used && full.data.login.uris[0].uri === 'https://e2e.example.com', 'server round-trip (sync) returns decrypted fields', full.data?.login);

// ---------- edit + password history ----------
await clickBtn('Edit');
await page.waitForSelector('#f-name');
await typeInto('#f-name', 'E2E Login edited');
await typeInto('#f-pass', 'Second-Pass-123!');
await clickBtn('Save');
await page.waitForFunction(() => document.querySelector('[aria-label="Item details"] h2')?.textContent === 'E2E Login edited', { timeout: 8000 }).catch(() => {});
ok((await detailTitle()) === 'E2E Login edited', 'edit saves and renames', await detailTitle());
await send(page, { t: 'sync' });
const edited = (await send(page, { t: 'cipher', id: created.id })).data;
ok(edited.login.password === 'Second-Pass-123!', 'edited password persisted on server', { name: edited.name, pw: edited.login.password });
ok(edited.passwordHistory?.[0]?.password === used, 'old password recorded in password history', edited.passwordHistory);
ok(/Password history/.test(await page.$eval('[aria-label="Item details"]', (e) => e.textContent ?? '')), 'password history shown in detail');

// ---------- favorite ----------
await page.click('button[aria-label="Add to favorites"]');
await page.waitForSelector('button[aria-label="Remove from favorites"]', { timeout: 5000 }).catch(() => {});
await send(page, { t: 'sync' });
ok((await send(page, { t: 'cipher', id: created.id })).data.favorite === true, 'favorite toggled and persisted');

// ---------- trash / restore / permanent delete ----------
await page.click('button[aria-label="More actions"]');
await menuItem('Move to trash');
ok(await toastSeen(/Moved to trash/), 'move to trash toast');
await send(page, { t: 'sync' });
ok(!!(await send(page, { t: 'cipher', id: created.id })).data.deletedDate, 'item has deletedDate on server');
ok(!(await titles()).includes('E2E Login edited'), 'trashed item leaves main list');
list = await send(page, { t: 'list' });

// open Trash scope
await show('Trash');
ok((await titles()).includes('E2E Login edited'), 'item visible under Trash scope');
(await page.$$('[role=option]'))[0]!.click();
await sleep(300);
await clickBtn('Restore');
ok(await toastSeen(/Item restored/), 'restore toast');
await send(page, { t: 'sync' });
ok(!(await send(page, { t: 'cipher', id: created.id })).data.deletedDate, 'restored on server');

// permanent delete
await page.goto(`chrome-extension://${id}/manager.html`);
await page.waitForSelector('[role=option]');
for (const o of await page.$$('[role=option]')) if ((await o.evaluate((e) => e.textContent ?? '')).includes('E2E Login edited')) { await o.click(); break; }
await page.waitForSelector('button[aria-label="More actions"]');
await page.click('button[aria-label="More actions"]'); await menuItem('Move to trash');
await sleep(600);
await show('Trash');
(await page.$$('[role=option]'))[0]!.click(); await sleep(300);
await page.click('button[aria-label="More actions"]'); await menuItem('Delete permanently');
await page.waitForSelector('[role=dialog]');
ok(/can.t be undone/.test(await page.$eval('[role=dialog]', (e) => e.textContent ?? '')), 'permanent delete asks for confirmation');
await page.click('xpath///div[@role="dialog"]//button[normalize-space(.)="Delete"]');
ok(await toastSeen(/Item deleted/), 'permanent delete toast');
await send(page, { t: 'sync' });
ok(!(await send(page, { t: 'list' })).data.items.some((i: any) => i.id === created.id), 'permanently deleted: gone after server sync');

// ---------- secure note ----------
await page.goto(`chrome-extension://${id}/manager.html`);
await page.waitForSelector('[role=option]');
await sheet('Secure note');
await page.waitForSelector('#f-name');
await page.type('#f-name', 'E2E Note');
await page.type('#f-notes', 'line one\nline two');
await clickBtn('Save');
await page.waitForFunction(() => document.querySelector('[aria-label="Item details"] h2')?.textContent === 'E2E Note', { timeout: 8000 }).catch(() => {});
ok((await detailTitle()) === 'E2E Note', 'secure note created');
await send(page, { t: 'sync' });
const note = (await send(page, { t: 'list' })).data.items.find((i: any) => i.name === 'E2E Note');
const noteFull = (await send(page, { t: 'cipher', id: note.id })).data;
ok(noteFull.type === 2 && noteFull.notes === 'line one\nline two', 'note body round-trips through server', noteFull.notes);

// validation
await sheet('Secure note');
await page.waitForSelector('#f-name');
await clickBtn('Save');
await sleep(300);
ok(/Name is required/.test(await page.$eval('[role=alert]', (e) => e.textContent ?? '').catch(() => '')), 'empty name rejected with inline error');
await page.keyboard.press('Escape'); await sleep(300);

// ---------- folders ----------
await sheet('Folder');
await page.waitForSelector('input[aria-label="Folder name"]');
await page.type('input[aria-label="Folder name"]', 'E2E Folder');
await clickBtn('Save');
ok(await toastSeen(/Folder created/), 'folder created toast');
await send(page, { t: 'sync' });
const folders = (await send(page, { t: 'list' })).data.folders;
const fo = folders.find((f: any) => f.name === 'E2E Folder');
ok(!!fo, 'folder exists on server after sync', folders);

// move note into the folder via editor
await page.waitForFunction(() => !document.querySelector('[role=dialog]'), { timeout: 5000 });
for (const o of await page.$$('[role=option]')) if ((await o.evaluate((e) => e.textContent ?? '')).includes('E2E Note')) { await o.click(); break; }
await sleep(400);
await clickBtn('Edit'); await page.waitForSelector('#f-folder');
await pick(page, '#f-folder', 'E2E Folder');
await clickBtn('Save'); await sleep(800);
await send(page, { t: 'sync' });
ok((await send(page, { t: 'cipher', id: note.id })).data.folderId === fo.id, 'item moved into folder');

// rename
await show('E2E Folder');
ok((await titles()).join() === 'E2E Note', 'folder scope lists its item', await titles());
await folderMenu('Rename folder');
await page.waitForSelector('input[aria-label="Folder name"]');
await typeInto('input[aria-label="Folder name"]', 'E2E Folder 2');
await clickBtn('Save');
ok(await toastSeen(/Folder renamed/), 'folder renamed toast');
await send(page, { t: 'sync' });
ok((await send(page, { t: 'list' })).data.folders.some((f: any) => f.name === 'E2E Folder 2'), 'rename persisted on server');

// delete folder keeps items
await folderMenu('Delete folder');
await page.waitForSelector('[role=dialog]');
await page.click('xpath///div[@role="dialog"]//button[normalize-space(.)="Delete"]');
ok(await toastSeen(/Folder deleted/), 'folder deleted toast');
await send(page, { t: 'sync' });
const after = (await send(page, { t: 'list' })).data;
ok(!after.folders.some((f: any) => f.name.startsWith('E2E Folder')) && after.items.some((i: any) => i.name === 'E2E Note'), 'folder gone on server; item survives');

// ---------- several at once ----------
const bulkIds: string[] = [];
for (const n of [1, 2, 3]) bulkIds.push((await send(page, { t: 'saveCipher', cipher: { id: null, type: 1, name: `E2E bulk ${n}`, notes: '', folderId: null, organizationId: null, collectionIds: [], favorite: false, reprompt: 0, login: { username: '', password: `pw${n}`, totp: '', uris: [] }, fields: [] } })).data);
await page.goto(`chrome-extension://${id}/manager.html`); await page.waitForSelector('[role=option]');
const rowNamed = async (name: string) => { for (const o of await page.$$('[role=option]')) if ((await o.evaluate((e) => e.querySelector('[data-testid=row-name]')?.textContent)) === name) return o; throw new Error(`no row ${name}`); };
const selectThree = async () => {
  await page.keyboard.down('Control'); await (await rowNamed('E2E bulk 1')).click(); await page.keyboard.up('Control');
  await page.keyboard.down('Shift'); await (await rowNamed('E2E bulk 3')).click(); await page.keyboard.up('Shift');
  await page.waitForSelector('[role=toolbar][aria-label="Selected items"]');
};
const deletedCount = async () => (await send(page, { t: 'list' })).data.items.filter((i: any) => bulkIds.includes(i.id) && i.deleted).length;
await selectThree();
ok(/3 selected/.test(await page.$eval('[role=toolbar]', (e) => e.textContent ?? '')), 'Ctrl and Shift click select a range');
await page.click('[role=toolbar] button[aria-label="Move to trash"]');
ok(await toastSeen(/3 items moved to trash/), 'bulk move to trash');
ok((await deletedCount()) === 3, 'all three are in the trash on the server');
await clickBtn('Undo'); await sleep(1500);
ok((await deletedCount()) === 0, 'Undo brings all three back');
await selectThree();
await page.click('[role=toolbar] button[aria-label="Move to trash"]'); await sleep(1500);
await show('Trash'); await selectThree();
await page.click('[role=toolbar] button[aria-label="Delete permanently"]'); await page.waitForSelector('[role=dialog]'); await sleep(250);
await page.click('xpath///div[@role="dialog"]//button[normalize-space(.)="Delete"]');
ok(await toastSeen(/3 items deleted/), 'bulk delete asks, then deletes');
ok(!(await send(page, { t: 'list' })).data.items.some((i: any) => bulkIds.includes(i.id)), 'gone on the server');
ok(!(await send(page, { t: 'bulk', op: 'trash', ids: [], folderId: null })).ok && !(await send(page, { t: 'bulk', op: 'wipe', ids: ['x'], folderId: null })).ok, 'background rejects malformed bulk requests');

// ---------- cleanup the note ----------
await send(page, { t: 'deleteCipher', id: note.id, permanent: true });
await send(page, { t: 'sync' });

// ---------- message validation ----------
const bad = await send(page, { t: 'saveCipher', cipher: { id: null, type: 99, name: 'x' } });
ok(!bad.ok, 'background rejects malformed saveCipher', bad);
const bad2 = await send(page, { t: 'generate', kind: 'password', opts: { length: 100000 } });
ok(!bad2.ok, 'background rejects out-of-range generator options', bad2);

const real = errors.filter((e) => !/favicon/i.test(e));
ok(real.length === 0, 'no console errors', real);
console.log(`${fail ? 'FAILED' : 'ALL PASSED'} ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
