import { session } from '@/background/session';
import { parseReq, type Req, type Res, type StatusInfo } from '@/lib/messages';
import { DEFAULT_SETTINGS, getLocal, getSettings, setLocal, type Settings } from '@/lib/storage';

const SETTING_KEYS = new Set(Object.keys(DEFAULT_SETTINGS));

async function statusInfo(): Promise<StatusInfo> {
  const account = await getLocal('account');
  return {
    status: await session.status(),
    account: account ? { email: account.email, serverUrl: account.serverUrl } : null,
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
    case 'unlock': return session.unlock(req.password);
    case 'lock': return session.lock();
    case 'logout': return session.logout();
    case 'sync': return session.sync();
    case 'vault': return session.getVault();
    case 'touch': return session.touch();
    case 'summary': return session.summary();
    case 'getSettings': return getSettings();
    case 'setSettings': {
      const patch: Partial<Settings> = {};
      for (const [k, v] of Object.entries(req.patch)) {
        if (SETTING_KEYS.has(k) && typeof v === typeof (DEFAULT_SETTINGS as any)[k]) (patch as any)[k] = v;
      }
      await setLocal('settings', { ...(await getSettings()), ...patch });
      if ('lockTimeoutMin' in patch) await session.touch();
      return getSettings();
    }
  }
}

export default defineBackground(() => {
  chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    // Only our own extension pages may talk to the vault; content scripts get their own narrow API (milestone 4).
    if (sender.id !== chrome.runtime.id || sender.tab?.url?.startsWith('http')) {
      sendResponse({ ok: false, error: 'forbidden' } satisfies Res);
      return false;
    }
    const req = parseReq(raw);
    if (!req) {
      sendResponse({ ok: false, error: 'bad request' } satisfies Res);
      return false;
    }
    handle(req).then(
      (data) => sendResponse({ ok: true, data } satisfies Res),
      (e) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) } satisfies Res),
    );
    return true;
  });

  chrome.alarms.onAlarm.addListener((a) => void session.onAlarm(a.name));

  chrome.idle.setDetectionInterval(60);
  chrome.idle.onStateChanged.addListener(async (state) => {
    if (state === 'locked' || state === 'idle') {
      if ((await getSettings()).lockOnIdle) await session.lock();
    }
  });

  // storage.session is cleared on browser restart; a restart leaves the account "locked".
  chrome.storage.session.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });
});
