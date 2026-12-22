import type { Status } from './messages';
import type { Settings } from './storage';

/** Passkey requests the page's MAIN-world script relays. Everything here comes from an untrusted page. */
export interface PkCreateOpts {
  id: string; rpId: string | null; rpName: string; challenge: string;
  user: { id: string; name: string; displayName: string };
  algs: number[]; exclude: string[]; residentKey: string | null; requireResidentKey: boolean; userVerification: string | null;
}
export interface PkGetOpts {
  id: string; rpId: string | null; challenge: string; allow: string[]; userVerification: string | null; conditional: boolean;
  /** The user has clicked or typed on the page. Set by the relay, never by the page. */
  active: boolean;
}

/**
 * The only requests a content script may make. It is a deliberately narrow surface:
 * the page URL is never taken from the message (the background uses `sender.url`),
 * and a fill only ever returns the credentials of an item that matches that URL.
 */
export type CReq =
  | { c: 'state' }
  | { c: 'matches'; kind: 'login' | 'otp' }
  | { c: 'fill'; id: string }
  | { c: 'totp'; id: string }
  | { c: 'copy'; id: string; field: CopyField }
  | { c: 'newLogin' }
  | { c: 'captured'; username: string; password: string }
  | { c: 'pending' }
  | { c: 'savePending'; name?: string }
  | { c: 'neverSave' }
  | { c: 'dismissPending' }
  | { c: 'generate' }
  | { c: 'openVault' }
  | { c: 'pkCreate'; opts: PkCreateOpts }
  | { c: 'pkGet'; opts: PkGetOpts }
  | { c: 'pkAbort'; id: string }
  | { c: 'pkAvailable' };

export interface CState { status: Status; autofillMenu: boolean; savePrompt: boolean; theme: Settings['theme'] }
export type CopyField = 'username' | 'password' | 'code';
/** What the menu shows. No secrets: `hasPassword` and `hasTotp` only say that there is one. */
export interface CMatch {
  id: string; name: string; username: string; hasPassword: boolean; hasTotp: boolean; reprompt: boolean;
  /** Saved for this very host, not just another part of the same domain. */
  exact: boolean;
  host: string; site: string; folder: string; modified: string;
  /** The website's icon as a data URL, or empty. */
  icon: string;
}
export interface CPending { mode: 'new' | 'update'; host: string; username: string; name: string; existingName: string | null }

const isStr = (v: unknown): v is string => typeof v === 'string';
const B64U = /^[A-Za-z0-9_-]*$/;
const b64u = (v: unknown, max: number): v is string => isStr(v) && v.length <= max && B64U.test(v);
const text = (v: unknown, max: number): v is string => isStr(v) && v.length <= max;
const idList = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 64 && v.every((x) => b64u(x, 1400));

function parsePkCreate(o: unknown): PkCreateOpts | null {
  if (!o || typeof o !== 'object') return null;
  const m = o as Record<string, any>;
  const u = m.user;
  if (!b64u(m.id, 64) || !m.id || !b64u(m.challenge, 1400) || !u || !b64u(u.id, 200) || !text(u.name, 300) || !text(u.displayName, 300)) return null;
  if (m.rpId !== null && !text(m.rpId, 253)) return null;
  if (!text(m.rpName, 300) || !idList(m.exclude)) return null;
  if (!Array.isArray(m.algs) || m.algs.length > 32 || !m.algs.every((a: unknown) => Number.isInteger(a))) return null;
  if (m.residentKey !== null && !text(m.residentKey, 20)) return null;
  if (m.userVerification !== null && !text(m.userVerification, 20)) return null;
  return {
    id: m.id, rpId: m.rpId, rpName: m.rpName, challenge: m.challenge, user: { id: u.id, name: u.name, displayName: u.displayName },
    algs: m.algs, exclude: m.exclude, residentKey: m.residentKey, requireResidentKey: m.requireResidentKey === true, userVerification: m.userVerification,
  };
}
function parsePkGet(o: unknown): PkGetOpts | null {
  if (!o || typeof o !== 'object') return null;
  const m = o as Record<string, any>;
  if (!b64u(m.id, 64) || !m.id || !b64u(m.challenge, 1400) || !idList(m.allow)) return null;
  if (m.rpId !== null && !text(m.rpId, 253)) return null;
  if (m.userVerification !== null && !text(m.userVerification, 20)) return null;
  return { id: m.id, rpId: m.rpId, challenge: m.challenge, allow: m.allow, userVerification: m.userVerification, conditional: m.conditional === true, active: m.active === true };
}

export function parseCReq(raw: unknown): CReq | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  switch (m.c) {
    case 'state': case 'pending': case 'neverSave': case 'dismissPending': case 'generate': case 'openVault': case 'newLogin': case 'pkAvailable':
      return { c: m.c };
    case 'savePending':
      return m.name === undefined ? { c: 'savePending' } : text(m.name, 200) ? { c: 'savePending', name: m.name } : null;
    case 'matches':
      return m.kind === 'login' || m.kind === 'otp' ? { c: 'matches', kind: m.kind } : null;
    case 'fill': case 'totp':
      return isStr(m.id) && m.id.length <= 64 ? { c: m.c, id: m.id } : null;
    case 'copy':
      return isStr(m.id) && m.id.length <= 64 && (m.field === 'username' || m.field === 'password' || m.field === 'code') ? { c: 'copy', id: m.id, field: m.field } : null;
    case 'captured':
      return isStr(m.username) && isStr(m.password) && m.username.length <= 1000 && m.password.length > 0 && m.password.length <= 1000
        ? { c: 'captured', username: m.username, password: m.password }
        : null;
    case 'pkCreate': { const opts = parsePkCreate(m.opts); return opts ? { c: 'pkCreate', opts } : null; }
    case 'pkGet': { const opts = parsePkGet(m.opts); return opts ? { c: 'pkGet', opts } : null; }
    case 'pkAbort': return b64u(m.id, 64) && m.id ? { c: 'pkAbort', id: m.id } : null;
    default:
      return null;
  }
}

/** Background -> content script. Sent only by our own background (checked via sender.id). */
export type BgToContent = { v: 'state-changed' } | { v: 'open-menu' } | { v: 'fill-generated' } | { v: 'fill-login'; id: string }
  /** The passkey card: show it for a request, fit it to its content, take it away. */
  | { v: 'passkey'; req: string } | { v: 'passkey-size'; req: string; height: number } | { v: 'passkey-close'; req: string };
export function parseBgToContent(raw: unknown): BgToContent | null {
  if (!raw || typeof raw !== 'object') return null;
  const { v, id, req, height } = raw as { v?: unknown; id?: unknown; req?: unknown; height?: unknown };
  if (v === 'passkey' || v === 'passkey-close') return isStr(req) && req.length <= 64 ? { v, req } : null;
  if (v === 'passkey-size') return isStr(req) && req.length <= 64 && typeof height === 'number' && height > 0 && height <= 4000 ? { v, req, height } : null;
  if (v === 'fill-login') return typeof id === 'string' && id.length <= 64 ? { v, id } : null;
  return v === 'state-changed' || v === 'open-menu' || v === 'fill-generated' ? { v } : null;
}
