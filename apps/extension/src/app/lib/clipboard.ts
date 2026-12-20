import { toast } from '../components/toast';

/** Copy, then ask the background to clear the clipboard after the configured delay. */
export async function copy(text: string, label: string, clearSec: number) {
  await navigator.clipboard.writeText(text);
  toast(`${label} copied`);
  if (clearSec > 0) void chrome.runtime.sendMessage({ t: 'clipboardClear', sec: clearSec });
}
