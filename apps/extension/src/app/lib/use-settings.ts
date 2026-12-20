import { useQuery, useQueryClient } from '@tanstack/react-query';
import { send } from '@/lib/messages';
import type { Settings } from '@/lib/storage';
import { toast } from '../components/toast';
import { settingsQ } from './queries';
import { copy } from './clipboard';

export function useSettings() {
  const qc = useQueryClient();
  const { data } = useQuery(settingsQ);
  const patch = async (p: Partial<Settings>) => {
    try { qc.setQueryData(['settings'], await send<Settings>({ t: 'setSettings', patch: p })); }
    catch (e) { toast(e instanceof Error ? e.message : 'Could not save the setting'); }
  };
  return { settings: data, patch };
}

/** Copy with the configured auto-clear delay. */
export function useCopy() {
  const { data } = useQuery(settingsQ);
  return (text: string, label: string) => copy(text, label, data?.clipboardClearSec ?? 30);
}
