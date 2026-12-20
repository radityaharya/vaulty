// Offscreen document: service workers have no clipboard access, so clearing happens here.
let timer: ReturnType<typeof setTimeout> | undefined;

chrome.runtime.onMessage.addListener((m) => {
  if (m?.t !== 'offscreenClipboardClear' || typeof m.sec !== 'number') return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    const ta = document.getElementById('t') as HTMLTextAreaElement;
    ta.value = ' ';
    ta.select();
    document.execCommand('copy');
    ta.value = '';
  }, m.sec * 1000);
});
