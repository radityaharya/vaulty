import puppeteer, { type Browser, type Frame, type Page } from 'puppeteer-core';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const seed = JSON.parse(readFileSync(new URL('./.seed.json', import.meta.url), 'utf8'));
export const EXT = new URL('../apps/extension/.output/chrome-mv3', import.meta.url).pathname;

/** Independent RFC 6238 generator (node:crypto), used to cross-check the app. */
export function totp(secret: string, t = Date.now()) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret.replace(/[\s=]/g, '').toUpperCase()) bits += A.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(Array.from({ length: bits.length >> 3 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2)));
  const ctr = Buffer.alloc(8);
  ctr.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
  const h = createHmac('sha1', key).update(ctr).digest();
  const o = h[h.length - 1]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

export async function launch(extra: string[] = []): Promise<{ browser: Browser; id: string; errors: string[] }> {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', headless: true, enableExtensions: [EXT], args: ['--no-sandbox', ...extra],
  });
  const sw = await browser.waitForTarget((t) => t.type() === 'service_worker', { timeout: 15000 });
  return { browser, id: new URL(sw.url()).host, errors: [] };
}

export function trackErrors(page: Page, errors: string[]) {
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
}

export const send = (page: Page, req: unknown) =>
  page.evaluate((r) => chrome.runtime.sendMessage(r), req) as Promise<{ ok: boolean; data?: any; error?: string }>;

/** Wait until the current 30s TOTP window has >=6s left so a code is not rejected mid-flight. */
export async function freshTotpWindow() {
  const left = 30000 - (Date.now() % 30000);
  if (left < 6000) await new Promise((r) => setTimeout(r, left + 200));
}

/** Choose an option by its text in one of our Select controls. */
export async function pick(page: Page, trigger: string, text: string) {
  await page.click(trigger);
  await page.waitForSelector('[data-slot=select-content][data-open] [role=option]');
  await new Promise((r) => setTimeout(r, 250));
  const el = await page.evaluateHandle((t) => [...document.querySelectorAll('[data-slot=select-content][data-open] [role=option]')].find((o) => o.textContent === t) as HTMLElement, text);
  await el.click();
  await page.waitForFunction(() => !document.querySelector('[data-slot=select-content][data-open]'));
}

const isPk = (url: string) => url.includes('passkey.html');
export const passkeyFrame = (page: Page): Frame | undefined => page.frames().find((f) => !f.detached && isPk(f.url()));
export const passkeyWindows = (b: Browser) => b.targets().filter((t) => t.type() === 'page' && isPk(t.url()));

/** The passkey card in the page, once it accepts input. Null if none shows up. */
export async function passkeyCard(page: Page, act: () => unknown, ms = 6000): Promise<Frame | null> {
  void act();
  for (let t = 0; t < ms; t += 100) {
    const f = passkeyFrame(page);
    if (f && (await f.$('[data-testid=pk-origin]').catch(() => null))) { await new Promise((r) => setTimeout(r, 900)); return f; }
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

/** The passkey prompt in a window of its own. */
export async function passkeyWindow(b: Browser, act: () => unknown, ms = 10000): Promise<Page | null> {
  const wait = b.waitForTarget((t) => t.type() === 'page' && isPk(t.url()), { timeout: ms }).then((t) => t, () => null);
  void act();
  const p = (await (await wait)?.asPage()) ?? null;
  if (p) { await p.setViewport({ width: 420, height: 580 }); await p.waitForSelector('[data-testid=pk-origin], form', { timeout: 8000 }); await new Promise((r) => setTimeout(r, 800)); }
  return p;
}
