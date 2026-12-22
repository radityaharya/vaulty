/*
 * Isolated-world relay for passkey requests. It forwards the page's WebAuthn options to the background as validated
 * messages and returns the answer. It never sees a key: signing happens in the background, and the page URL is taken
 * from the message sender by the background, not from anything the page says.
 */
export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_start',
  allFrames: true,
  main() {
    // Async, so that a throw also becomes a rejection: after an extension update, `chrome.runtime` is gone in open tabs.
    const ask = async (msg: unknown): Promise<{ ok: boolean; data?: unknown; error?: string } | undefined> => chrome.runtime.sendMessage(msg);
    window.addEventListener('message', (e) => {
      if (e.source !== window) return;
      const d = e.data;
      if (!d || typeof d !== 'object' || typeof d.id !== 'string') return;
      if (d.vaultyPk === 'abort') {
        void ask({ c: 'pkAbort', id: d.id }).catch(() => {});
        return;
      }
      if (d.vaultyPk !== 'req' || !['create', 'get', 'available'].includes(d.kind)) return;
      const reply = (ok: boolean, payload: unknown) =>
        window.postMessage(ok ? { vaultyPk: 'res', id: d.id, ok, data: payload } : { vaultyPk: 'res', id: d.id, ok, error: payload }, window.origin);
      if (d.kind === 'available') {
        ask({ c: 'pkAvailable' }).then((r) => reply(true, r?.ok === true && r.data === true), () => reply(true, false));
        return;
      }
      // Saving a passkey needs a click or key press on this page first. For signing in, the background decides.
      const used = navigator.userActivation.hasBeenActive;
      if (!used && d.kind === 'create') { reply(false, 'pk:fallback'); return; }
      ask({ c: d.kind === 'create' ? 'pkCreate' : 'pkGet', opts: { ...d.opts, active: used } }).then(
        (r) => {
          if (r?.ok) reply(true, r.data);
          else reply(false, r?.error?.startsWith('pk:') ? r.error : 'pk:fallback');
        },
        () => reply(false, 'pk:fallback'),
      );
    });
  },
});
