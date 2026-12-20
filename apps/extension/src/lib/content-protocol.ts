import type { Status, TotpInfo } from './messages';
import type { Settings } from './storage';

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
  | { c: 'captured'; username: string; password: string }
  | { c: 'pending' }
  | { c: 'savePending' }
  | { c: 'dismissPending' }
  | { c: 'generate' }
  | { c: 'openVault' };

export interface CState { status: Status; autofillMenu: boolean; savePrompt: boolean; theme: Settings['theme'] }
export interface CMatch { id: string; name: string; username: string; hasTotp: boolean; reprompt: boolean }
export interface CPending { mode: 'new' | 'update'; host: string; username: string; existingName: string | null }
export type { TotpInfo };

const isStr = (v: unknown): v is string => typeof v === 'string';

export function parseCReq(raw: unknown): CReq | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  switch (m.c) {
    case 'state': case 'pending': case 'savePending': case 'dismissPending': case 'generate': case 'openVault':
      return { c: m.c };
    case 'matches':
      return m.kind === 'login' || m.kind === 'otp' ? { c: 'matches', kind: m.kind } : null;
    case 'fill': case 'totp':
      return isStr(m.id) && m.id.length <= 64 ? { c: m.c, id: m.id } : null;
    case 'captured':
      return isStr(m.username) && isStr(m.password) && m.username.length <= 1000 && m.password.length > 0 && m.password.length <= 1000
        ? { c: 'captured', username: m.username, password: m.password }
        : null;
    default:
      return null;
  }
}

/** Background -> content script. Sent only by our own background (checked via sender.id). */
export type BgToContent = { v: 'open-menu' } | { v: 'fill-generated' };
export function parseBgToContent(raw: unknown): BgToContent | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = (raw as { v?: unknown }).v;
  return v === 'open-menu' || v === 'fill-generated' ? { v } : null;
}
