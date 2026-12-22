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
    window.addEventListener('message', (e) => {
      if (e.source !== window) return;
      const d = e.data;
      if (!d || typeof d !== 'object' || typeof d.id !== 'string') return;
      if (d.vaultyPk === 'abort') {
        void chrome.runtime.sendMessage({ c: 'pkAbort', id: d.id }).catch(() => {});
        return;
      }
      if (d.vaultyPk !== 'req' || (d.kind !== 'create' && d.kind !== 'get')) return;
      const reply = (ok: boolean, payload: unknown) =>
        window.postMessage(ok ? { vaultyPk: 'res', id: d.id, ok, data: payload } : { vaultyPk: 'res', id: d.id, ok, error: payload }, window.origin);
      // A window may only open after the user has interacted with this page. Otherwise Chrome's own rules apply.
      if (!navigator.userActivation.hasBeenActive) { reply(false, 'pk:fallback'); return; }
      chrome.runtime.sendMessage({ c: d.kind === 'create' ? 'pkCreate' : 'pkGet', opts: d.opts }).then(
        (r: { ok: boolean; data?: unknown; error?: string } | undefined) => {
          if (r?.ok) reply(true, r.data);
          else reply(false, r?.error?.startsWith('pk:') ? r.error : 'pk:fallback');
        },
        () => reply(false, 'pk:fallback'),
      );
    });
  },
});
