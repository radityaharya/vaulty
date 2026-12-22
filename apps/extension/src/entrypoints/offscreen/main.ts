// Offscreen document: service workers have no clipboard access, so copying and clearing happen here.
let timer: ReturnType<typeof setTimeout> | undefined;

chrome.runtime.onMessage.addListener((m, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;
  if (m?.t === 'offscreenClipboardFlush') { if (timer !== undefined) clear(); return; }
  if (m?.t === 'offscreenClipboardWrite' && typeof m.text === 'string' && typeof m.sec === 'number') {
    const done = put(m.text);
    if (done) {
      clearTimeout(timer);
      timer = m.sec > 0 ? setTimeout(clear, m.sec * 1000) : undefined;
    }
    sendResponse(done);
    return;
  }
  if (m?.t !== 'offscreenClipboardClear' || typeof m.sec !== 'number') return;
  clearTimeout(timer);
  timer = setTimeout(clear, m.sec * 1000);
});

function put(text: string): boolean {
  const ta = document.getElementById('t') as HTMLTextAreaElement;
  ta.value = text;
  ta.select();
  const done = document.execCommand('copy');
  ta.value = '';
  return done;
}

function clear() {
  clearTimeout(timer);
  timer = undefined;
  put(' ');
}
