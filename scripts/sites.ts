/** Local test sites for page-integration tests. Each one styles the page differently on purpose. */
export const SITES = {
  normal: { port: 4101, css: `body{font:16px system-ui;background:#fff;color:#222}` },
  hostile: {
    port: 4102,
    css: `
      *{font:700 31px/2 "Comic Sans MS",cursive !important;color:#f0f !important;letter-spacing:6px !important;
        text-transform:uppercase !important;text-shadow:2px 2px red !important;border:3px dashed lime !important;
        margin:7px !important;padding:9px !important;background:#ff0 !important;box-sizing:content-box !important;
        line-height:3 !important;font-variant:small-caps !important;filter:hue-rotate(90deg);}
      div,span,button,svg,p,ul,li{display:block !important;position:relative !important;transform:rotate(2deg) !important;
        width:auto !important;height:auto !important;overflow:visible !important;opacity:.9 !important}
      svg{fill:red !important;stroke:blue !important}
      body{background:#300}`,
  },
  smallRoot: { port: 4103, css: `html{font-size:10px}body{font-size:1.4rem;background:#eef;font-family:Georgia,serif}` },
  bigRoot: { port: 4104, css: `html{font-size:26px}body{font-size:1rem;background:#fed;font-family:monospace}` },
} as const;
export type SiteName = keyof typeof SITES;
export const origin = (n: SiteName) => `http://site-${n.toLowerCase()}.localhost:${SITES[n].port}`;

const page = (css: string, body: string) =>
  `<!doctype html><meta charset=utf-8><title>site</title><style>${css}
  .f{position:absolute;left:40px;width:300px}</style>${body}`;

export const loginPage = (css: string) =>
  page(css, `<form method=post action=/done>
    <input id=u class=f style="top:60px" name=email type=text autocomplete=username placeholder=Email>
    <input id=p class=f style="top:110px" name=password type=password autocomplete=current-password placeholder=Password>
    <button id=go class=f style="top:160px;width:120px" type=submit>Sign in</button></form>`);

export const signupPage = (css: string) =>
  page(css, `<form method=post action=/done>
    <input id=u class=f style="top:60px" name=email type=text placeholder=Email>
    <input id=p class=f style="top:110px" name=password type=password autocomplete=new-password placeholder=Password>
    <input id=p2 class=f style="top:160px" name=confirm type=password autocomplete=new-password placeholder=Confirm>
    <button class=f style="top:210px;width:120px" type=submit>Create account</button></form>`);

export const otpPage = (css: string) =>
  page(css, `<form method=post action=/done><input id=otp class=f style="top:60px" name=otp inputmode=numeric autocomplete=one-time-code placeholder=Code></form>`);

export const donePage = (css: string) => page(css, `<p id=done style="position:absolute;top:60px;left:40px">Welcome</p>`);

export function startSites() {
  const servers = (Object.keys(SITES) as SiteName[]).map((n) =>
    Bun.serve({
      port: SITES[n].port,
      hostname: '127.0.0.1',
      fetch(req) {
        const path = new URL(req.url).pathname;
        const css = SITES[n].css;
        const html = path === '/signup' ? signupPage(css) : path === '/otp' ? otpPage(css) : path === '/done' ? donePage(css) : loginPage(css);
        return new Response(html, { headers: { 'content-type': 'text/html' } });
      },
    }),
  );
  return () => servers.forEach((s) => s.stop(true));
}
