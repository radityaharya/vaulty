import puppeteer from 'puppeteer-core';
import { readFileSync, writeFileSync } from 'node:fs';
const svg = readFileSync(new URL('../apps/extension/public/icon.svg', import.meta.url), 'utf8');
const out = new URL('../apps/extension/public/icon/', import.meta.url).pathname;
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const p = await b.newPage();
for (const n of [16, 32, 48, 96, 128]) {
  await p.setViewport({ width: n, height: n, deviceScaleFactor: 1 });
  await p.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${n}px;height:${n}px}</style>${svg}`);
  writeFileSync(`${out}${n}.png`, await p.screenshot({ omitBackground: true, type: 'png' }));
}
await b.close();
