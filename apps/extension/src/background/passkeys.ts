import { getPublicSuffix } from 'tldts';
import { session } from './session';
import { assertPasskey, createPasskey, credentialIdToWire } from '@vaulty/core/fido2/authenticator';
import { anyMatches } from '@/lib/match';
import { getSettings } from '@/lib/storage';
import type { BgToContent, PkCreateOpts, PkGetOpts } from '@/lib/content-protocol';
import type { PkChoice, PkView } from '@/lib/messages';
import type { CipherView, Fido2View } from '@vaulty/core/vault/types';

const TIMEOUT_MS = 2 * 60_000;
const FALLBACK = 'pk:fallback';
const notAllowed = (m = 'The operation either timed out or was not allowed.') => new Error(`pk:NotAllowedError:${m}`);

type Decision = { action: 'approve' | 'cancel' | 'fallback'; cipherId: string | null; credentialId: string | null };
interface Active {
  req: string; pageKey: string; kind: 'create' | 'get'; origin: string; url: string; rpId: string;
  rpName: string; userName: string; windowId: number | null;
  /** The site wants user verification. "preferred" counts too: many sites say that and then refuse a sign-in without it. */
  mustVerify: boolean; verified: boolean;
  /** Credential ids the site accepts. Empty means any. */
  allow: string[];
  /** Credential ids the site already has for this account. It does not want a second one next to them. */
  exclude: string[];
  /** Asked in a card on the page, or in a window of its own. */
  surface: 'card' | 'window';
  /** The one document that may act as this request's card. */
  cardDoc: string | null; shown: boolean;
  settle: (d: Decision) => void; timer: ReturnType<typeof setTimeout>;
}
const active = new Map<string, Active>();

/** rpId must be the page's host or a registrable parent of it, and never a public suffix like "com". */
function validRpId(rpId: string, host: string): boolean {
  if (!/^[a-z0-9.-]+$/i.test(rpId)) return false;
  const rp = rpId.toLowerCase(), h = host.toLowerCase();
  if (rp !== h && !h.endsWith(`.${rp}`)) return false;
  if (rp === 'localhost' || rp === h) return true;
  return getPublicSuffix(rp, { allowPrivateDomains: true }) !== rp;
}

function pageOrigin(sender: chrome.runtime.MessageSender): URL {
  if (sender.frameId !== 0) throw new Error(FALLBACK); // cross-frame WebAuthn needs permissions-policy handling we do not do
  const u = new URL(sender.url ?? '');
  const secure = u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname.endsWith('.localhost') || u.hostname === '127.0.0.1'));
  if (!secure) throw new Error(FALLBACK);
  return u;
}

async function preflight(): Promise<void> {
  const s = await getSettings();
  if (!s.passkeys || (await session.status()) === 'loggedOut') throw new Error(FALLBACK);
}

/** Whether a passkey request from this page would be handled by Vaulty. */
export async function pkAvailable(sender: chrome.runtime.MessageSender): Promise<boolean> {
  try { pageOrigin(sender); await preflight(); return true; } catch { return false; }
}

/** Null for an id we cannot read, so that one damaged passkey does not hide the others. */
const wireId = (f: Fido2View): string | null => { try { return credentialIdToWire(f.credentialId); } catch { return null; } };
const accepted = (allow: string[], f: Fido2View) => !allow.length || allow.includes(wireId(f) ?? '');

const loginsWithPasskeys = async (rpId: string): Promise<{ c: CipherView; f: Fido2View }[]> => {
  const { ciphers } = await session.getVault();
  return ciphers.flatMap((c) => c.deletedDate || c.decryptError || !c.login ? [] : c.login.fido2Credentials.filter((f) => f.rpId === rpId && wireId(f) !== null).map((f) => ({ c, f })));
};

const alreadySaved = async (rpId: string, exclude: string[]) =>
  exclude.length ? (await loginsWithPasskeys(rpId)).find(({ f }) => exclude.includes(wireId(f) ?? '')) : undefined;

/** Tabs whose last request was turned down, so a page cannot reopen the window in a loop. */
const refused = new Map<number, number>();
/** Tabs that opened a window before the user touched the page. That is allowed once, then only after a click or key press. */
const unprompted = new Set<number>();

const tabOf = (a: Pick<Active, 'pageKey'>) => Number(a.pageKey.split(':')[0]);
const toPage = (a: Active, msg: BgToContent): Promise<{ ok?: boolean } | null> => chrome.tabs.sendMessage(tabOf(a), msg, { frameId: 0 }).catch(() => null);

async function openWindow(a: Active, pick: number | null = null) {
  a.surface = 'window';
  void toPage(a, { v: 'passkey-close', req: a.req });
  try {
    const w = await chrome.windows.create({ url: chrome.runtime.getURL(`passkey.html?req=${a.req}${pick === null ? '' : `&pick=${pick}`}`), type: 'popup', width: 420, height: 580, focused: true });
    a.windowId = w?.id ?? null;
    if (!active.has(a.req) && a.windowId !== null) void chrome.windows.remove(a.windowId).catch(() => {});
  } catch { a.settle({ action: 'fallback', cipherId: null, credentialId: null }); }
}

/** Shows the card on the page. Pages that cannot show it (still loading, an open modal dialog, no frames allowed) get a window. */
async function present(a: Active) {
  for (let i = 0; i < 10; i++) {
    const r = await toPage(a, { v: 'passkey', req: a.req });
    if (!active.has(a.req)) { void toPage(a, { v: 'passkey-close', req: a.req }); return; }
    if (r?.ok) {
      setTimeout(() => { if (active.has(a.req) && a.surface === 'card' && !a.shown) void openWindow(a); }, 2500);
      return;
    }
    if (r) break;
    await new Promise((done) => setTimeout(done, 150));
  }
  if (active.has(a.req)) await openWindow(a);
}

export const isPasskeyCard = (s: chrome.runtime.MessageSender) =>
  !!s.url?.startsWith(chrome.runtime.getURL('passkey.html')) && !!s.tab?.url?.startsWith('http');

/** A page could load our passkey page itself, so a request only answers to the first card in its own tab. */
export function claimCard(req: string, s: chrome.runtime.MessageSender): void {
  const a = active.get(req);
  if (!a || a.surface !== 'card' || s.tab?.id !== tabOf(a) || !s.documentId || (a.cardDoc ?? s.documentId) !== s.documentId) throw new Error('This request has expired');
  a.cardDoc = s.documentId;
}

export async function pkPopout(req: string, pick: number | null) {
  const a = active.get(req);
  if (!a) throw new Error('This request has expired');
  if (a.surface === 'card') await openWindow(a, pick);
  return null;
}

export async function pkSize(req: string, height: number) {
  const a = active.get(req);
  if (a?.surface === 'card') { a.shown = true; await toPage(a, { v: 'passkey-size', req, height }); }
  return null;
}

async function open(a: Omit<Active, 'settle' | 'timer' | 'windowId' | 'verified' | 'surface' | 'cardDoc' | 'shown'>): Promise<Decision & { verified: boolean }> {
  const tabId = tabOf(a);
  if ([...active.values()].some((x) => x.pageKey.startsWith(`${tabId}:`))) throw notAllowed('Another passkey request is already open.');
  if (Date.now() - (refused.get(tabId) ?? 0) < 3000) throw notAllowed();
  return new Promise((resolve) => {
    const rec: Active = { ...a, windowId: null, verified: false, surface: 'card', cardDoc: null, shown: false, settle: () => {}, timer: setTimeout(() => rec.settle({ action: 'cancel', cipherId: null, credentialId: null }), TIMEOUT_MS) };
    rec.settle = (d) => {
      clearTimeout(rec.timer);
      active.delete(rec.req);
      if (d.action === 'cancel') refused.set(tabId, Date.now());
      if (rec.surface === 'card') void toPage(rec, { v: 'passkey-close', req: rec.req });
      if (rec.windowId !== null) void chrome.windows.remove(rec.windowId).catch(() => {});
      resolve({ ...d, verified: rec.verified });
    };
    active.set(rec.req, rec);
    void present(rec);
  });
}

const pageKey = (s: chrome.runtime.MessageSender, id: string) => `${s.tab?.id}:${s.frameId}:${id}`;

export async function pkCreate(o: PkCreateOpts, sender: chrome.runtime.MessageSender): Promise<unknown> {
  await preflight();
  const u = pageOrigin(sender);
  const rpId = o.rpId ?? u.hostname;
  if (!validRpId(rpId, u.hostname)) throw new Error('pk:SecurityError:The relying party ID is not valid for this origin.');
  if (o.algs.length && !o.algs.includes(-7)) throw new Error(FALLBACK); // we only make ES256 passkeys

  const key = pageKey(sender, o.id);
  const req = crypto.randomUUID();
  const d = await open({ req, pageKey: key, kind: 'create', origin: u.origin, url: sender.url!, rpId, rpName: o.rpName, userName: o.user.name, allow: [], exclude: o.exclude, mustVerify: o.userVerification !== 'discouraged' });
  if (d.action === 'fallback') throw new Error(FALLBACK);
  if (d.action !== 'approve') throw notAllowed();
  if (await alreadySaved(rpId, o.exclude)) throw new Error('pk:InvalidStateError:A passkey for this account already exists.');

  const { credential, result } = await createPasskey({
    rpId, rpName: o.rpName || rpId, origin: u.origin, challenge: o.challenge, user: o.user,
    discoverable: o.requireResidentKey || o.residentKey === 'required' || o.residentKey === 'preferred' || o.residentKey === null,
    userVerified: d.verified,
  });
  if (d.cipherId) await session.requireOpen(d.cipherId);
  await session.savePasskey({ cipherId: d.cipherId, url: sender.url!, rpName: o.rpName, credential });
  return { ...result, discoverable: credential.discoverable === 'true' };
}

export async function pkGet(o: PkGetOpts, sender: chrome.runtime.MessageSender): Promise<unknown> {
  await preflight();
  const u = pageOrigin(sender);
  const rpId = o.rpId ?? u.hostname;
  if (!validRpId(rpId, u.hostname)) throw new Error('pk:SecurityError:The relying party ID is not valid for this origin.');

  // Locked: we cannot know whether a passkey exists, so ask the user to unlock in the window first.
  if ((await session.status()) === 'unlocked') {
    const found = (await loginsWithPasskeys(rpId)).filter(({ f }) => accepted(o.allow, f));
    if (!found.length) throw new Error(FALLBACK);
  } else if (!o.active) throw new Error(FALLBACK);
  const tabId = sender.tab?.id ?? -1;
  if (o.active) unprompted.delete(tabId);
  else if (unprompted.has(tabId)) throw new Error(FALLBACK);
  else unprompted.add(tabId);

  const req = crypto.randomUUID();
  const d = await open({ req, pageKey: pageKey(sender, o.id), kind: 'get', origin: u.origin, url: sender.url!, rpId, rpName: rpId, userName: '', allow: o.allow, exclude: [], mustVerify: o.userVerification !== 'discouraged' });
  if (d.action === 'fallback') throw new Error(FALLBACK);
  if (d.action !== 'approve' || !d.cipherId || !d.credentialId) throw notAllowed();

  const hit = (await loginsWithPasskeys(rpId)).find(({ c, f }) => c.id === d.cipherId && f.credentialId === d.credentialId);
  if (hit && !session.isOpen(hit.c)) throw notAllowed();
  if (!hit || !accepted(o.allow, hit.f)) throw notAllowed();
  return assertPasskey({ credential: hit.f, rpId, origin: u.origin, challenge: o.challenge, userVerified: d.verified });
}

export function pkAbort(id: string, sender: chrome.runtime.MessageSender) {
  const key = pageKey(sender, id);
  for (const a of active.values()) if (a.pageKey === key) a.settle({ action: 'cancel', cipherId: null, credentialId: null });
}

/** What the approval window shows. Only logins for the requesting site are ever listed. */
export async function pkView(reqId: string): Promise<PkView> {
  const a = active.get(reqId);
  if (!a) throw new Error('This request has expired');
  const status = await session.status();
  if (status === 'unlocked' && (await session.recentlyVerified())) a.verified = true;
  const base = { kind: a.kind, status, origin: a.origin, rpId: a.rpId, rpName: a.rpName, userName: a.userName, mustVerify: a.mustVerify && !a.verified };
  if (status !== 'unlocked') return { ...base, choices: [], existing: null };
  const held = a.kind === 'create' ? await alreadySaved(a.rpId, a.exclude) : undefined;
  if (held) {
    const { c, f } = held;
    return { ...base, choices: [], existing: { id: c.id, credentialId: f.credentialId, label: c.name, sub: f.userDisplayName || f.userName || c.login!.username, isNew: false } };
  }
  const choices: PkChoice[] = [];
  if (a.kind === 'get') {
    for (const { c, f } of await loginsWithPasskeys(a.rpId)) {
      if (!accepted(a.allow, f)) continue;
      choices.push({ id: c.id, credentialId: f.credentialId, label: c.name, sub: f.userDisplayName || f.userName || c.login!.username, isNew: false, reprompt: !session.isOpen(c) });
    }
  } else {
    const { ciphers } = await session.getVault();
    for (const c of ciphers) {
      if (c.type !== 1 || c.deletedDate || c.decryptError || !c.login || !anyMatches(c.login.uris, a.url)) continue;
      choices.push({ id: c.id, credentialId: null, label: c.name, sub: c.login.username || 'No username', isNew: false, reprompt: !session.isOpen(c) });
    }
  }
  return { ...base, choices, existing: null };
}

/** Checks the master password for one request, and opens the chosen item if it asks for it too. */
export async function pkVerify(reqId: string, cipherId: string | null, password: string) {
  const a = active.get(reqId);
  if (!a) throw new Error('This request has expired');
  await session.verifyPassword(password);
  a.verified = true;
  if (cipherId) session.openItem(cipherId);
}

export async function pkDecide(reqId: string, d: Decision) {
  const a = active.get(reqId);
  if (!a) throw new Error('This request has expired');
  if (d.action === 'approve' && a.mustVerify && !a.verified && !(a.kind === 'create' && (await alreadySaved(a.rpId, a.exclude)))) throw new Error('Enter your master password first');
  if (d.action === 'approve' && d.cipherId) await session.requireOpen(d.cipherId);
  a.settle(d);
}

export function registerPasskeyListeners() {
  // The card holds a port open, so leaving the page (or the page removing the card) ends the request.
  chrome.runtime.onConnect.addListener((port) => {
    if (!port.name.startsWith('pk:') || !port.sender || !isPasskeyCard(port.sender)) return;
    const req = port.name.slice(3);
    try { claimCard(req, port.sender); } catch { port.disconnect(); return; }
    port.onDisconnect.addListener(() => {
      const a = active.get(req);
      if (a?.surface !== 'card') return;
      a.settle({ action: 'cancel', cipherId: null, credentialId: null });
      refused.delete(tabOf(a));
    });
  });
  chrome.windows.onRemoved.addListener((windowId) => {
    for (const a of active.values()) if (a.windowId === windowId) { a.windowId = null; a.settle({ action: 'cancel', cipherId: null, credentialId: null }); }
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    refused.delete(tabId);
    unprompted.delete(tabId);
    for (const a of active.values()) if (a.pageKey.startsWith(`${tabId}:`)) a.settle({ action: 'cancel', cipherId: null, credentialId: null });
  });
}
