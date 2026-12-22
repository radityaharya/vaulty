// Offscreen document: service workers have no clipboard access, so clearing happens here.
let timer: ReturnType<typeof setTimeout> | undefined;

chrome.runtime.onMessage.addListener((m) => {
  if (m?.t === 'offscreenClipboardFlush') { if (timer !== undefined) clear(); return; }
  if (m?.t !== 'offscreenClipboardClear' || typeof m.sec !== 'number') return;
  clearTimeout(timer);
  timer = setTimeout(clear, m.sec * 1000);
});

function clear() {
  clearTimeout(timer);
  timer = undefined;
    const ta = document.getElementById('t') as HTMLTextAreaElement;
    ta.value = ' ';
    ta.select();
    document.execCommand('copy');
    ta.value = '';
}
