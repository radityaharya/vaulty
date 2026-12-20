import { toast } from '../components/toast';
import { showCopyToast } from '../components/vaulty/copy-toast';

const clearClipboard = (sec: number) => chrome.runtime.sendMessage({ t: 'clipboardClear', sec });

/** Copy, then ask the background to clear the clipboard after the configured delay. */
export async function copy(text: string, label: string, clearSec: number) {
  await navigator.clipboard.writeText(text);
  if (clearSec <= 0) return toast(`${label} copied`);
  showCopyToast(label, clearSec, () => void clearClipboard(0));
  void clearClipboard(clearSec);
}
