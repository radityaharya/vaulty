import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { send } from '@/lib/messages';
import { cn } from '@vaulty/ui/lib/utils';
import { statusQ } from '../lib/queries';
import { toast } from './toast';

const ago = (at: number) => {
  const min = Math.floor((Date.now() - at) / 60_000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.floor(min / 60)} h ago` : `${Math.floor(min / 1440)} d ago`;
};

export function SyncStatus({ short }: { short?: boolean }) {
  const qc = useQueryClient();
  const { data } = useQuery(statusQ);
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const { at, error } = data.sync;
  const old = Date.now() - at > 86_400_000;
  async function sync() {
    setBusy(true);
    try { await send({ t: 'sync' }); await qc.invalidateQueries(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Sync failed'); }
    finally { setBusy(false); }
  }
  return (
    <button type="button" aria-label="Sync now" title={error ?? 'Click to sync now'} disabled={busy} onClick={() => void sync()}
      className="flex h-7 min-w-0 items-center gap-1.5 rounded-sm px-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
      <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', busy ? 'animate-pulse bg-muted-foreground' : error ? 'bg-destructive' : old ? 'bg-star' : 'bg-success')} />
      <span className="truncate">{busy ? 'Syncing' : error ? 'Sync failed' : short ? ago(at) : `Synced ${ago(at)}`}</span>
    </button>
  );
}
