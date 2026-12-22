// Service workers have no clipboard access, so an offscreen document does the work.
async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: [chrome.offscreen.Reason.CLIPBOARD],
    justification: 'Copy logins picked in the page menu, and clear copied passwords after a delay',
  });
}

export async function scheduleClipboardClear(sec: number) {
  await ensureOffscreen();
  await chrome.runtime.sendMessage({ t: 'offscreenClipboardClear', sec });
}

/** Copies, then clears after `sec` seconds. 0 leaves it there. */
export async function writeClipboard(text: string, sec: number) {
  await ensureOffscreen();
  const done = await chrome.runtime.sendMessage({ t: 'offscreenClipboardWrite', text, sec });
  if (done !== true) throw new Error('Could not copy');
}

/** A copied secret should not outlive the unlocked vault. Only clears when a timed clear is still pending. */
export async function flushClipboard() {
  if (await chrome.offscreen.hasDocument()) await chrome.runtime.sendMessage({ t: 'offscreenClipboardFlush' }).catch(() => {});
}
