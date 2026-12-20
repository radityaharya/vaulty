import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { send } from '@/lib/messages';
import { Button } from '@vaulty/ui/primitives/button';
import { Input } from '@vaulty/ui/primitives/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@vaulty/ui/primitives/dialog';
import { toast } from './toast';

export const DELETE_MARK = '\u0000delete';

/** Create, rename or delete a folder. `name === DELETE_MARK` means the delete confirmation. */
export function FolderDialog({ state, onClose, onDeleted }: { state: { id: string | null; name: string } | null; onClose: () => void; onDeleted: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const deleting = state?.name === DELETE_MARK;
  useEffect(() => { setName(state && !deleting ? state.name : ''); setError(''); }, [state, deleting]);

  async function run(fn: () => Promise<unknown>, msg: string, after?: () => void) {
    setBusy(true); setError('');
    try { await fn(); await qc.invalidateQueries(); toast(msg); after?.(); onClose(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        {deleting ? (
          <>
            <DialogHeader>
              <DialogTitle>Delete folder?</DialogTitle>
              <DialogDescription>Items inside are kept and moved to “No folder”.</DialogDescription>
            </DialogHeader>
            {error && <p role="alert" className="text-destructive text-xs">{error}</p>}
            <DialogFooter>
              <Button variant="ghost" onClick={onClose}>Cancel</Button>
              <Button variant="destructive" disabled={busy} onClick={() => void run(() => send({ t: 'deleteFolder', id: state!.id! }), 'Folder deleted', onDeleted)}>Delete</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) void run(() => send({ t: 'saveFolder', id: state?.id ?? null, name: name.trim() }), state?.id ? 'Folder renamed' : 'Folder created'); }}>
            <DialogHeader><DialogTitle>{state?.id ? 'Rename folder' : 'New folder'}</DialogTitle></DialogHeader>
            <div className="py-3">
              <Input autoFocus aria-label="Folder name" placeholder="Folder name" value={name} onChange={(e) => setName(e.target.value)} />
              {error && <p role="alert" className="text-destructive mt-2 text-xs">{error}</p>}
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={busy || !name.trim()}>{busy && <Loader2 className="animate-spin" />}Save</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
