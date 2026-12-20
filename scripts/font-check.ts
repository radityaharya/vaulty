import { launch } from './lib';
const { browser, id } = await launch();
const page = await browser.newPage();
await page.goto(`chrome-extension://${id}/popup.html`);
await page.waitForSelector('#email');
console.log(JSON.stringify(await page.evaluate(() => {
  const hits: string[] = [];
  for (const ss of document.styleSheets) for (const r of ss.cssRules) walk(r);
  function walk(r: CSSRule) {
    if ('cssRules' in r) for (const c of (r as CSSGroupingRule).cssRules) walk(c);
    const s = r as CSSStyleRule;
    if (s.style?.fontFamily && /^(html|body|:root|\*)/.test(s.selectorText ?? '')) hits.push(`${s.selectorText} => ${s.style.fontFamily}`);
  }
  return { html: getComputedStyle(document.documentElement).fontFamily, body: getComputedStyle(document.body).fontFamily, label: getComputedStyle(document.querySelector('label')!).fontFamily, hits, sheets: document.styleSheets.length };
}), null, 1));
await browser.close();
