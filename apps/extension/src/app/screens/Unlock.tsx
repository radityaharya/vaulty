import { useState } from 'react';
import { LockKeyhole, Loader2 } from 'lucide-react';
import { send } from '@/lib/messages';
import { Button } from '@vaulty/ui/primitives/button';
import { Input } from '@vaulty/ui/primitives/input';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { statusQ } from '../lib/queries';

export function Unlock() {
  const qc = useQueryClient();
  const { data: info } = useQuery(statusQ);
  const refresh = () => qc.invalidateQueries();
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { await send({ t: 'unlock', password: pw }); setPw(''); await refresh(); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); setPw(''); }
    finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="animate-in-fast flex min-h-full flex-col justify-center gap-5 px-6 py-8">
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="bg-muted text-muted-foreground grid size-10 place-items-center rounded-xl"><LockKeyhole size={20} /></span>
        <h1 className="text-lg font-semibold tracking-tight">Vault locked</h1>
        <p className="text-muted-foreground text-xs">{info?.account?.email}</p>
      </div>
      <Input type="password" autoFocus autoComplete="current-password" placeholder="Master password" aria-label="Master password"
        value={pw} onChange={(e) => setPw(e.target.value)} aria-invalid={!!error} />
      {error && <p role="alert" className="text-destructive -mt-3 text-xs">{error}</p>}
      <div className="flex flex-col gap-2">
        <Button type="submit" disabled={busy || !pw}>{busy && <Loader2 className="animate-spin" />}Unlock</Button>
        <Button type="button" variant="ghost" size="sm" onClick={async () => { await send({ t: 'logout' }); await refresh(); }}>Log out</Button>
      </div>
    </form>
  );
}
