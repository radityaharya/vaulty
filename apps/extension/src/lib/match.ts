import { getDomain, getHostname } from 'tldts';
import { UriMatch } from '@vaulty/core/vault/types';

export interface UriRule { uri: string; match: number | null }

function parse(u: string): URL | null {
  try { return new URL(u.includes('://') ? u : `https://${u}`); } catch { return null; }
}

/** Registrable domain, or the bare hostname for IPs / single-label hosts like "localhost". */
const baseOf = (host: string) => getDomain(host, { allowPrivateDomains: true }) ?? host;

/** Hosts that serve user-written pages under a domain people have logins for. Bitwarden excludes the same ones. */
const UNTRUSTED_HOSTS = new Set(['script.google.com']);

/** Only http(s) pages get autofill. */
export const isFillable = (url: string) => /^https?:$/.test(parse(url)?.protocol ?? '');

/** Does a stored URI rule apply to the page at `pageUrl`? `defaultMatch` is the user's global default. */
export function uriMatches(rule: UriRule, pageUrl: string, defaultMatch: number = UriMatch.Domain): boolean {
  const page = parse(pageUrl);
  if (!page || !isFillable(pageUrl)) return false;
  const mode = rule.match ?? defaultMatch;
  if (mode === UriMatch.Never) return false;
  const raw = rule.uri.trim();
  if (!raw) return false;
  if (mode === UriMatch.RegEx) {
    try { return new RegExp(raw, 'i').test(pageUrl); } catch { return false; }
  }
  if (mode === UriMatch.StartsWith) return pageUrl.toLowerCase().startsWith((parse(raw)?.href ?? raw).toLowerCase());
  const stored = parse(raw);
  if (!stored) return false;
  if (mode === UriMatch.Exact) return stored.href === page.href;
  if (mode === UriMatch.Host) return stored.hostname === page.hostname && stored.port === page.port;
  // Domain: same registrable domain; for a scheme-less/ip/localhost stored value fall back to hostname equality
  const a = getHostname(stored.hostname) ?? stored.hostname;
  const b = getHostname(page.hostname) ?? page.hostname;
  if (UNTRUSTED_HOSTS.has(b) && a !== b) return false;
  return baseOf(a) === baseOf(b);
}

export const anyMatches = (rules: UriRule[], pageUrl: string, defaultMatch?: number) =>
  rules.some((r) => uriMatches(r, pageUrl, defaultMatch));

/** The very host and port of the page, not just its domain. "www." does not count as a difference. */
export function sameHost(rule: UriRule, pageUrl: string): boolean {
  const a = parse(rule.uri.trim()), b = parse(pageUrl);
  const host = (u: URL) => u.host.replace(/^www\./, '');
  return !!a && !!b && host(a) === host(b);
}

/** The domain shared by a site's subdomains, for display. */
export const siteName = (pageUrl: string) => baseOf(parse(pageUrl)?.hostname ?? '');

/** Same registrable domain (used to decide whether a pending save prompt belongs to the page after a redirect). */
export function sameSite(a: string, b: string): boolean {
  const pa = parse(a), pb = parse(b);
  return !!pa && !!pb && baseOf(pa.hostname) === baseOf(pb.hostname);
}
