import puppeteer from 'puppeteer-core';
const ext = new URL('../apps/extension/.output/chrome-mv3', import.meta.url).pathname;
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  enableExtensions: [ext],
  args: ['--no-sandbox'],
});
const target = await browser.waitForTarget((t) => t.type() === 'service_worker', { timeout: 15000 });
const worker = await target.worker();
await new Promise((r) => setTimeout(r, 4000));
console.log(JSON.stringify(await worker!.evaluate(() => (globalThis as any).__wasmResult)));
await browser.close();
