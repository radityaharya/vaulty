import { session } from './session';
import { pkAbort, pkAvailable, pkCreate, pkGet } from './passkeys';
import { loadSdk } from '@vaulty/core/sdk/wasm';
import { generatePassword, DEFAULT_PASSWORD } from '@vaulty/core/generator';
import { generateTotp } from '@vaulty/core/totp';
import { siteIcons } from './icons';
import { hostsOf } from '@/lib/hosts';
import { writeClipboard } from './clipboard';
import { anyMatches, isFillable, sameHost, sameSite, siteName, uriMatches } from '@/lib/match';
import { getLocal, getSession, getSettings, removeSession, setLocal, setSession, type PendingSave } from '@/lib/storage';
import type { CMatch, CPending, CReq, CState } from '@/lib/content-protocol';
import type { CipherView } from '@vaulty/core/vault/types';
import type { TotpInfo } from '@/lib/messages';

const PENDING_TTL_MS = 2 * 60_000;

/** Logins for this very host first, then the rest of the domain. Within each, the last used comes first. */
export async function matching(url: string): Promise<CipherView[]> {
  if ((await session.status()) !== 'unlocked' || !isFillable(url)) return [];
  const { ciphers } = await session.getVault();
  const used = (await getLocal('usage')) ?? {};
  const exact = (c: CipherView) => Number(c.login!.uris.some((u) => sameHost(u, url)));
  return ciphers
    .filter((c) => c.type === 1 && !c.deletedDate && !c.decryptError && c.login && anyMatches(c.login.uris, url))
    .sort((a, b) => exact(b) - exact(a) || (used[b.id] ?? 0) - (used[a.id] ?? 0) || Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name));
}

/** Re-checks on every fill that the item really belongs to the sender's URL, so a page can never ask for another site's secrets. */
async function owned(id: string, url: string): Promise<CipherView> {
  const c = (await matching(url)).find((x) => x.id === id);
  if (!c) throw new Error('No matching login for this page');
  return c;
}

async function pendingFor(tabId: number | undefined, url: string): Promise<PendingSave | null> {
  const p = await getSession('pending');
  if (!p || tabId === undefined || p.tabId !== tabId) return null;
  if (Date.now() - p.at > PENDING_TTL_MS) { await removeSession('pending'); return null; }
  return sameSite(p.url, url) ? p : null;
}

/** An https login never goes to an http page, where anyone on the network can read or change the form. */
function secureEnough(c: CipherView, url: string): boolean {
  const u = new URL(url);
  if (u.protocol === 'https:' || u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
  return c.login!.uris.some((r) => /^http:\/\//i.test(r.uri.trim()) && anyMatches([r], url));
}

/** A frame from another site inside this tab. The user sees the outer page's address, so nothing is offered there. */
function foreignFrame(sender: chrome.runtime.MessageSender): boolean {
  return sender.frameId !== 0 && !sameSite(sender.tab?.url ?? '', sender.url ?? '');
}

async function currentCode(key: string): Promise<TotpInfo> {
  await loadSdk();
  const now = Date.now();
  const r = generateTotp(key, now);
  return { code: r.code, period: r.period, steam: key.trim().toLowerCase().startsWith('steam://'), expiresAt: (Math.floor(now / 1000 / r.period) + 1) * r.period * 1000 };
}

const INSECURE = 'This page is not secure (http), but the login was saved for https.';
const REPROMPT = 'This item asks for your master password. Open Vaulty to use it.';

export async function handleContent(req: CReq, sender: chrome.runtime.MessageSender): Promise<unknown> {
  const url = sender.url ?? '';
  const tabId = sender.tab?.id;
  if (!isFillable(url)) throw new Error('Not a web page');
  // Sandboxed frames report the origin "null" while keeping the URL of the site they were loaded from.
  if (sender.origin !== new URL(url).origin) throw new Error('Not available in this frame');
  const settings = await getSettings();

  switch (req.c) {
    case 'state':
      return { status: await session.status(), autofillMenu: settings.autofillMenu, savePrompt: settings.savePrompt, theme: settings.theme } satisfies CState;
    case 'matches': {
      if (!settings.autofillMenu || foreignFrame(sender)) return [];
      const all = await matching(url);
      const list = req.kind === 'otp' ? all.filter((c) => !!c.login?.totp) : all;
      const folders = new Map((await session.getVault()).folders.map((f) => [f.id, f.name]));
      const icons = await siteIcons();
      return list.map((c): CMatch => {
        const uris = c.login!.uris;
        const here = uris.find((u) => sameHost(u, url));
        const shown = (here ?? uris.find((u) => uriMatches(u, url)))?.uri.trim() ?? '';
        return {
          id: c.id, name: c.name, username: c.login!.username, hasPassword: !!c.login!.password, hasTotp: !!c.login!.totp, reprompt: !session.isOpen(c),
          exact: !!here, host: shown.replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, ''), site: siteName(url),
          folder: (c.folderId && folders.get(c.folderId)) || '', modified: c.revisionDate,
          icon: hostsOf(uris).map((h) => icons[h]).find(Boolean) ?? '',
        };
      });
    }
    case 'fill': {
      if (foreignFrame(sender)) throw new Error('This form belongs to another site');
      const c = await owned(req.id, url);
      if (!secureEnough(c, url)) throw new Error(INSECURE);
      if (!session.isOpen(c)) throw new Error(REPROMPT);
      await session.touch();
      await session.recordUse(c.id);
      return { username: c.login!.username, password: c.login!.password };
    }
    case 'totp': {
      if (foreignFrame(sender)) throw new Error('This form belongs to another site');
      const c = await owned(req.id, url);
      if (!secureEnough(c, url)) throw new Error(INSECURE);
      if (!session.isOpen(c)) throw new Error(REPROMPT);
      const key = c.login!.totp;
      if (!key) throw new Error('No authenticator key on this item');
      return currentCode(key);
    }
    case 'copy': {
      // The value goes straight to the clipboard and is never sent to the page's process.
      if (foreignFrame(sender)) throw new Error('This form belongs to another site');
      const c = await owned(req.id, url);
      const l = c.login!;
      if (req.field !== 'username') {
        if (!secureEnough(c, url)) throw new Error(INSECURE);
        if (!session.isOpen(c)) throw new Error(REPROMPT);
      }
      const value = req.field === 'username' ? l.username : req.field === 'password' ? l.password : l.totp && (await currentCode(l.totp)).code;
      if (!value) throw new Error('Nothing to copy');
      await writeClipboard(value, settings.clipboardClearSec);
      await session.touch();
      await session.recordUse(c.id);
      return null;
    }
    case 'newLogin':
      if (foreignFrame(sender)) throw new Error('This form belongs to another site');
      await chrome.tabs.create({ url: chrome.runtime.getURL(`manager.html?site=${encodeURIComponent(new URL(url).origin)}#/new/1`), openerTabId: tabId });
      return null;
    case 'generate':
      await loadSdk();
      return generatePassword(DEFAULT_PASSWORD);
    case 'captured': {
      if (!settings.savePrompt || tabId === undefined || foreignFrame(sender) || (await session.status()) !== 'unlocked') return null;
      if ((await getLocal('neverSave'))?.includes(new URL(url).hostname)) return null;
      const here = await matching(url);
      // On a password-only step the username was typed on an earlier page, so a single saved login is taken to be the one.
      const same = req.username ? here.filter((c) => c.login!.username === req.username) : here.some((c) => c.login!.password === req.password) || here.length === 1 ? here : [];
      if (same.some((c) => c.login!.password === req.password)) return null; // already saved
      const existing = same[0] ?? null;
      await setSession({ pending: {
        tabId, url, username: req.username || (existing?.login!.username ?? ''), password: req.password,
        mode: existing ? 'update' : 'new', existingId: existing?.id ?? null, existingName: existing?.name ?? null, at: Date.now(),
      } });
      return null;
    }
    case 'pending': {
      const p = await pendingFor(tabId, url);
      return p ? ({ mode: p.mode, host: new URL(p.url).hostname, username: p.username, name: p.existingName ?? new URL(p.url).hostname.replace(/^www\./, ''), existingName: p.existingName } satisfies CPending) : null;
    }
    case 'savePending': {
      const p = await pendingFor(tabId, url);
      if (!p) throw new Error('Nothing to save');
      if (p.existingId) await session.requireOpen(p.existingId);
      await session.upsertLogin({ id: p.existingId, url: p.url, username: p.username, password: p.password, name: req.name?.trim() || undefined });
      await removeSession('pending');
      return null;
    }
    case 'neverSave': {
      const host = new URL(url).hostname;
      const never = (await getLocal('neverSave')) ?? [];
      if (!never.includes(host)) await setLocal('neverSave', [...never, host]);
      await removeSession('pending');
      return null;
    }
    case 'dismissPending':
      await removeSession('pending');
      return null;
    case 'pkCreate': return pkCreate(req.opts, sender);
    case 'pkGet': return pkGet(req.opts, sender);
    case 'pkAvailable': return pkAvailable(sender);
    case 'pkAbort': pkAbort(req.id, sender); return null;
    case 'openVault':
      try { await chrome.action.openPopup(); }
      catch { await chrome.windows.create({ url: chrome.runtime.getURL('popup.html'), type: 'popup', width: 416, height: 640 }); }
      return null;
  }
}
