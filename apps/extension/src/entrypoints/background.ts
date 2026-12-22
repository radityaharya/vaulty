import { session } from '@/background/session';
import { claimCard, isPasskeyCard, pkDecide, pkPopout, pkSize, pkVerify, pkView, registerPasskeyListeners } from '@/background/passkeys';
import { registerTwoFactorListeners, tfResult, tfView } from '@/background/twofactor';
import { flushClipboard, scheduleClipboardClear } from '@/background/clipboard';
import { forgetIcons, siteIcons } from '@/background/icons';
import { handleContent, matching } from '@/background/content-api';
import { parseCReq, type BgToContent } from '@/lib/content-protocol';
import { loadSdk } from '@vaulty/core/sdk/wasm';
import { fromB64, toB64 } from '@vaulty/core/b64';
import { generatePassphrase, generatePassword } from '@vaulty/core/generator';
import { parseReq, type Req, type Res, type StatusInfo } from '@/lib/messages';
import { DEFAULT_SETTINGS, getLocal, getSession, getSettings, setLocal, type Settings } from '@/lib/storage';

const SETTING_KEYS = new Set(Object.keys(DEFAULT_SETTINGS));

async function statusInfo(): Promise<StatusInfo> {
  const account = await getLocal('account');
  return {
    status: await session.status(),
    account: account ? { email: account.email, serverUrl: account.serverUrl } : null,
    sync: { at: (await getLocal('syncedAt')) ?? 0, error: (await getSession('syncError')) ?? null },
  };
}

async function handle(req: Req): Promise<unknown> {
  switch (req.t) {
    case 'status': return statusInfo();
    case 'login': {
      const r = await session.login(req.email, req.password, req.twoFactor);
      return r.ok ? { ok: true } : r;
    }
    case 'sendEmailCode': return session.sendEmailCode();
    case 'cancelLogin': return session.cancelLogin();
    case 'externalTwoFactor': {
      const r = await session.externalTwoFactor(req.provider, req.remember);
      return r.ok ? { ok: true } : r;
    }
    case 'tfWebauthnRequest': return tfView();
    case 'tfWebauthnResult': tfResult(req.id, req.token, req.error); return null;
    case 'unlock': return session.unlock(req.password);
    case 'lock': return session.lock();
    case 'logout': return session.logout();
    case 'sync': return session.sync();
    case 'uriRepairCount': return session.uriRepairCount();
    case 'repairUris': return session.repairUris();
    case 'list': return session.getList();
    case 'cipher': return session.viewCipher(req.id);
    case 'grantItem': return session.grantItem(req.id, req.password);
    case 'touch': return session.touch();
    case 'pkRequest': return pkView(req.req);
    case 'pkPopout': return pkPopout(req.req, req.pick);
    case 'pkSize': return pkSize(req.req, req.height);
    case 'pkVerify': return pkVerify(req.req, req.cipherId, req.password);
    case 'pkDecide': await pkDecide(req.req, { action: req.action, cipherId: req.cipherId, credentialId: req.credentialId }); return null;
    case 'saveCipher':
      if (req.cipher.id) await session.requireOpen(req.cipher.id);
      return session.saveCipher(req.cipher);
    case 'deleteCipher': return session.deleteCipher(req.id, req.permanent);
    case 'restoreCipher': return session.restoreCipher(req.id);
    case 'bulk': return session.bulk(req.op, req.ids, req.folderId);
    case 'setFavorite': return session.setFavorite(req.id, req.favorite);
    case 'saveFolder': return session.saveFolder(req.id, req.name);
    case 'deleteFolder': return session.deleteFolder(req.id);
    case 'totp':
      await session.requireOpen(req.id);
      return session.totp(req.id);
    case 'addAttachment': return session.addAttachment(req.id, req.fileName, fromB64(req.data));
    case 'deleteAttachment': return session.deleteAttachment(req.id, req.attachmentId);
    case 'getAttachment': {
      await session.requireOpen(req.id);
      const a = await session.getAttachment(req.id, req.attachmentId);
      return { name: a.name, data: toB64(a.data) };
    }
    case 'generate': {
      await loadSdk();
      return req.kind === 'password' ? generatePassword(req.opts) : generatePassphrase(req.opts);
    }
    case 'clipboardClear': return scheduleClipboardClear(req.sec);
    case 'summary': return session.summary();
    case 'health': return req.cached ? session.cachedHealth() : session.health(req.exposed && (await getSettings()).breachCheck);
    case 'strength': return session.strength(req.id, req.password);
    case 'siteMatches': {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const url = tab?.url ?? '';
      if (!/^https?:/.test(url)) return { host: '', ids: [] };
      return { host: new URL(url).hostname.replace(/^www\./, ''), ids: (await matching(url)).map((c) => c.id) };
    }
    case 'usage': return (await getLocal('usage')) ?? {};
    case 'icons': return siteIcons();
    case 'used': return session.recordUse(req.id);
    case 'fillTab': {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (tab?.id === undefined) throw new Error('No page to fill');
      // The page itself first, then its frames. A frame from another site is refused by the 'fill' request.
      type Filled = { ok: boolean; none?: boolean; error?: string } | null;
      const ask = (frameId: number) => chrome.tabs.sendMessage(tab.id!, { v: 'fill-login', id: req.id }, { frameId }).catch(() => null) as Promise<Filled>;
      let r = await ask(0);
      if (r?.none) {
        const frames = (await chrome.webNavigation.getAllFrames({ tabId: tab.id })) ?? [];
        for (const f of frames.filter((x) => x.frameId !== 0 && /^https?:/.test(x.url))) {
          const next = await ask(f.frameId);
          if (next && !next.none) r = next;
          if (next?.ok) break;
        }
      }
      if (r?.none) throw new Error('No login fields on this page');
      if (!r) throw new Error('Vaulty cannot fill this page');
      if (!r.ok) throw new Error(r.error ?? 'Could not fill');
      await session.recordUse(req.id);
      return null;
    }
    case 'getSettings': return getSettings();
    case 'setSettings': {
      const patch: Partial<Settings> = {};
      for (const [k, v] of Object.entries(req.patch)) {
        if (SETTING_KEYS.has(k) && typeof v === typeof (DEFAULT_SETTINGS as any)[k]) (patch as any)[k] = v;
      }
      if (patch.serverUrl !== undefined) {
        if ((await session.status()) !== 'loggedOut') throw new Error('Log out before changing the server.');
        let u: URL;
        try { u = new URL(patch.serverUrl.trim()); } catch { throw new Error('Enter a full URL, like https://vault.example.com'); }
        const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname.endsWith('.localhost');
        if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new Error('Use https:// (http:// is only allowed for localhost).');
        patch.serverUrl = u.origin + (u.pathname === '/' ? '' : u.pathname.replace(/\/$/, ''));
      }
      await setLocal('settings', { ...(await getSettings()), ...patch });
      if (patch.siteIcons === false) await forgetIcons(true);
      if ('lockTimeoutMin' in patch) await session.touch();
      return getSettings();
    }
  }
}

/** Toolbar button opens either the popup or the side panel, per the user's setting. */
async function applySurface() {
  const { surface } = await getSettings();
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: surface === 'sidepanel' });
  await chrome.action.setPopup({ popup: surface === 'sidepanel' ? '' : 'popup.html' });
}

async function openSidePanel(windowId?: number) {
  const w = windowId ?? (await chrome.windows.getCurrent()).id!;
  await chrome.sidePanel.open({ windowId: w });
}

/** Content scripts cannot read extension storage, so they are told when to ask for the state again. */
async function announce() {
  for (const t of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })) if (t.id !== undefined) void toTab(t.id, { v: 'state-changed' });
}

function toTab(tabId: number, msg: BgToContent, frameId?: number) {
  return chrome.tabs.sendMessage(tabId, msg, frameId !== undefined ? { frameId } : undefined).catch(() => {});
}

export default defineBackground(() => {
  registerPasskeyListeners();
  registerTwoFactorListeners();
  void applySurface();
  chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.create({ id: 'open-side-panel', title: 'Open Vaulty in side panel', contexts: ['action'] });
    chrome.contextMenus.create({ id: 'fill', title: 'Fill with Vaulty', contexts: ['editable'] });
    chrome.contextMenus.create({ id: 'generate', title: 'Generate password with Vaulty', contexts: ['editable'] });
  });
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'open-side-panel' && tab?.windowId !== undefined) void openSidePanel(tab.windowId);
    if ((info.menuItemId === 'fill' || info.menuItemId === 'generate') && tab?.id !== undefined) {
      void toTab(tab.id, info.menuItemId === 'fill' ? { v: 'open-menu' } : { v: 'fill-generated' }, info.frameId);
    }
  });
  chrome.commands.onCommand.addListener((cmd) => {
    if (cmd === 'open-side-panel') void openSidePanel();
    if (cmd === 'autofill') {
      void chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => { if (t?.id !== undefined) void toTab(t.id, { v: 'open-menu' }); });
    }
  });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area === 'local' && c.settings) { void applySurface(); void announce(); }
    if (area === 'session' && c.status && c.status.newValue !== c.status.oldValue) {
      void announce();
      if (c.status.newValue !== 'unlocked') { void flushClipboard(); void forgetIcons(c.status.newValue === 'loggedOut'); }
    }
  });

  chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) {
      sendResponse({ ok: false, error: 'forbidden' } satisfies Res);
      return false;
    }
    const respond = (p: Promise<unknown>) => {
      p.then(
        (data) => sendResponse({ ok: true, data } satisfies Res),
        (e) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) } satisfies Res),
      );
      return true;
    };
    // Our passkey page inside a web page. It can only work on the one request it was opened for.
    if (isPasskeyCard(sender)) {
      const req = parseReq(raw);
      if (req?.t === 'getSettings') return respond(handle(req));
      if (req?.t === 'pkRequest' || req?.t === 'pkDecide' || req?.t === 'pkPopout' || req?.t === 'pkSize') return respond((async () => { claimCard(req.req, sender); return handle(req); })());
      sendResponse({ ok: false, error: 'bad request' } satisfies Res);
      return false;
    }
    // Content scripts (running in web pages) get only the narrow, URL-checked API; never the full vault protocol.
    if (sender.tab?.url?.startsWith('http') || sender.url?.startsWith('http')) {
      const creq = parseCReq(raw);
      if (!creq) { sendResponse({ ok: false, error: 'bad request' } satisfies Res); return false; }
      return respond(handleContent(creq, sender));
    }
    const req = parseReq(raw);
    if (!req) { sendResponse({ ok: false, error: 'bad request' } satisfies Res); return false; }
    return respond(handle(req));
  });

  chrome.alarms.onAlarm.addListener((a) => void session.onAlarm(a.name));

  void session.startSyncAlarm();

  chrome.idle.setDetectionInterval(300);
  chrome.idle.onStateChanged.addListener(async (state) => {
    if (state === 'locked' || state === 'idle') {
      if ((await getSettings()).lockOnIdle) await session.lock();
    }
  });

  // storage.session is cleared on browser restart; a restart leaves the account "locked".
  void chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
});
