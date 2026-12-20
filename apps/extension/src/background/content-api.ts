import { session } from './session';
import { pkAbort, pkCreate, pkGet } from './passkeys';
import { loadSdk } from '@vaulty/core/sdk/wasm';
import { generatePassword, DEFAULT_PASSWORD } from '@vaulty/core/generator';
import { generateTotp } from '@vaulty/core/totp';
import { anyMatches, isFillable, sameSite } from '@/lib/match';
import { getLocal, getSession, getSettings, removeSession, setLocal, setSession, type PendingSave } from '@/lib/storage';
import type { CMatch, CPending, CReq, CState } from '@/lib/content-protocol';
import type { CipherView } from '@vaulty/core/vault/types';
import type { TotpInfo } from '@/lib/messages';

const PENDING_TTL_MS = 2 * 60_000;

export async function matching(url: string): Promise<CipherView[]> {
  if ((await session.status()) !== 'unlocked' || !isFillable(url)) return [];
  const { ciphers } = await session.getVault();
  return ciphers
    .filter((c) => c.type === 1 && !c.deletedDate && !c.decryptError && c.login && anyMatches(c.login.uris, url))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name));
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

const REPROMPT = 'This item asks for your master password. Open Vaulty to use it.';

export async function handleContent(req: CReq, sender: chrome.runtime.MessageSender): Promise<unknown> {
  const url = sender.url ?? '';
  const tabId = sender.tab?.id;
  if (!isFillable(url)) throw new Error('Not a web page');
  const settings = await getSettings();

  switch (req.c) {
    case 'state':
      return { status: await session.status(), autofillMenu: settings.autofillMenu, savePrompt: settings.savePrompt, theme: settings.theme } satisfies CState;
    case 'matches': {
      if (!settings.autofillMenu) return [];
      const all = await matching(url);
      const list = req.kind === 'otp' ? all.filter((c) => !!c.login?.totp) : all;
      return list.map((c): CMatch => ({ id: c.id, name: c.name, username: c.login!.username, hasTotp: !!c.login!.totp, reprompt: c.reprompt === 1 }));
    }
    case 'fill': {
      const c = await owned(req.id, url);
      if (c.reprompt === 1) throw new Error(REPROMPT);
      return { username: c.login!.username, password: c.login!.password };
    }
    case 'totp': {
      const c = await owned(req.id, url);
      if (c.reprompt === 1) throw new Error(REPROMPT);
      const key = c.login!.totp;
      if (!key) throw new Error('No authenticator key on this item');
      await loadSdk();
      const now = Date.now();
      const r = generateTotp(key, now);
      return { code: r.code, period: r.period, steam: key.trim().toLowerCase().startsWith('steam://'), expiresAt: (Math.floor(now / 1000 / r.period) + 1) * r.period * 1000 } satisfies TotpInfo;
    }
    case 'generate':
      await loadSdk();
      return generatePassword(DEFAULT_PASSWORD);
    case 'captured': {
      if (!settings.savePrompt || tabId === undefined || (await session.status()) !== 'unlocked') return null;
      if ((await getLocal('neverSave'))?.includes(new URL(url).hostname)) return null;
      const same = (await matching(url)).filter((c) => c.login!.username === req.username);
      if (same.some((c) => c.login!.password === req.password)) return null; // already saved
      const existing = same[0] ?? null;
      await setSession({ pending: {
        tabId, url, username: req.username, password: req.password,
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
    case 'pkAbort': pkAbort(req.id, sender); return null;
    case 'openVault':
      try { await chrome.action.openPopup(); }
      catch { await chrome.windows.create({ url: chrome.runtime.getURL('popup.html'), type: 'popup', width: 740, height: 600 }); }
      return null;
  }
}
