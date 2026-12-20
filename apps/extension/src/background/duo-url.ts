// Pure helpers for the Duo universal-prompt redirect. No extension APIs, so they can be unit-tested under bun.
const DUO_HOST = /(^|\.)(duosecurity|duofederal)\.com$/;

/** The server's duo-redirect-connector page carries `code` and `state` in its URL; the login token is `code|state`. */
export function duoTokenFromUrl(raw: string, serverUrl: string): string | null {
  let u: URL, s: URL;
  try { u = new URL(raw); s = new URL(serverUrl); } catch { return null; }
  if (u.origin !== s.origin || !u.pathname.endsWith('/duo-redirect-connector.html')) return null;
  const code = u.searchParams.get('code');
  const state = u.searchParams.get('state');
  return code && state ? `${code}|${state}` : null;
}

export function validDuoUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try { const u = new URL(raw); return u.protocol === 'https:' && DUO_HOST.test(u.hostname); } catch { return false; }
}

