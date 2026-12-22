import { Dialog } from '@base-ui/react/dialog';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ArrowRight, FolderPlus, Globe, Plus, X } from 'lucide-react';
import { Button } from '@vaulty/ui/primitives/button';
import { siteQ } from '../lib/queries';
import { setDraft, type Draft } from '../lib/ui-store';
import { ItemIcon } from './ItemIcon';

const TYPES = [[1, 'Login'], [3, 'Card'], [2, 'Secure note'], [4, 'Identity']] as const;

export function NewItemSheet({ compact, open, onOpenChange, onNewFolder }: { compact?: boolean; open: boolean; onOpenChange: (o: boolean) => void; onNewFolder: () => void }) {
  const nav = useNavigate();
  const site = useQuery(siteQ);
  const host = site.data?.host;
  const go = (type: number, draft: Draft | null = null) => {
    setDraft(draft);
    onOpenChange(false);
    void nav({ to: '/new/$type', params: { type: String(type) } });
  };
  const tile = 'flex flex-col items-start gap-3 rounded-xl border border-border bg-card p-3 text-sm font-semibold hover:bg-accent';
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger render={<Button aria-label="New item" className={compact ? 'w-9 px-0' : undefined} />}><Plus className="text-brand-on-primary" />{!compact && 'New'}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Popup className="animate-in-fast fixed inset-x-0 bottom-0 z-50 mx-auto max-w-[440px] rounded-t-2xl bg-background p-3.5 shadow-float outline-none">
          <span aria-hidden className="mx-auto mb-2.5 block h-1 w-9 rounded-full bg-input" />
          <div className="mb-3 flex items-center justify-between">
            <Dialog.Title className="font-display text-lg font-bold">New item</Dialog.Title>
            <Dialog.Close render={<Button variant="ghost" size="icon" aria-label="Close" />}><X /></Dialog.Close>
          </div>
          {host && (
            <button type="button" onClick={() => go(1, { name: host, uri: `https://${host}` })}
              className="mb-2.5 flex w-full items-center gap-3 rounded-xl bg-brand p-3 text-left text-brand-foreground">
              <span className="grid size-9 place-items-center rounded-md bg-brand-foreground text-brand"><Globe className="size-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">Login for {host}</span>
                <span className="block text-xs">Name and website filled in</span>
              </span>
              <ArrowRight className="size-4" />
            </button>
          )}
          <div className="grid grid-cols-3 gap-2">
            {TYPES.map(([type, label]) => (
              <button key={type} type="button" className={tile} onClick={() => go(type)}>
                <ItemIcon type={type} name="A" />{label}
              </button>
            ))}
            <button type="button" className={tile} onClick={() => { onOpenChange(false); onNewFolder(); }}>
              <span className="grid size-9 place-items-center rounded-md bg-secondary"><FolderPlus className="size-4" /></span>Folder
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
