import { useState } from 'react';
import { ArrowRight, Clock, Loader2, Lock } from 'lucide-react';
import { send } from '@/lib/messages';
import { Button } from '@vaulty/ui/primitives/button';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { settingsQ, statusQ } from '../lib/queries';
import { AuthFrame, AuthHeader, FieldShell } from '../components/AuthShell';

export function Unlock() {
  const qc = useQueryClient();
  const { data: info } = useQuery(statusQ);
  const { data: settings } = useQuery(settingsQ);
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

  const timeout = settings?.lockTimeoutMin;
  const note = !settings ? '' : timeout && timeout > 0 ? `Locks after ${timeout} min` : timeout === -1 ? 'Stays unlocked while the browser runs' : 'Locks when the browser restarts';

  return (
    <AuthFrame>
      <AuthHeader />
      <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <div className="relative flex size-28 items-center justify-center">
          <svg aria-hidden viewBox="0 0 112 112" className="absolute inset-0 text-border"><circle cx="56" cy="56" r="55" fill="none" stroke="currentColor" strokeDasharray="2 6" strokeLinecap="round" /></svg>
          <span aria-hidden className="flex size-20 -rotate-6 items-center justify-center rounded-[26px] bg-brand text-brand-foreground"><Lock className="size-9" /></span>
        </div>
        <h1 className="mt-[18px] font-display text-[26px] font-bold">Vault locked</h1>
        <p data-testid="auth-subtitle" className="mt-1 text-[13px] font-medium text-muted-foreground">{info?.account?.email}</p>

        <form onSubmit={submit} className="mt-[18px] flex w-full flex-col gap-2.5">
          <FieldShell className="h-[46px] pr-[5px]" invalid={!!error}>
            <label htmlFor="unlock-pw" className="sr-only">Master password</label>
            <input id="unlock-pw" type="password" autoFocus autoComplete="current-password" placeholder="Master password" spellCheck={false}
              aria-invalid={!!error} aria-describedby={error ? 'unlock-error' : undefined}
              value={pw} onChange={(e) => setPw(e.target.value)}
              className="h-full min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-muted-foreground" />
            <Button type="submit" size="icon" aria-label="Unlock" className="w-9" disabled={busy || !pw}>
              {busy ? <Loader2 className="animate-spin" /> : <ArrowRight />}
            </Button>
          </FieldShell>
          {error && <p id="unlock-error" role="alert" className="text-left text-xs text-destructive-text">{error}</p>}
        </form>
      </div>
      <footer className="flex items-center justify-between px-4 pb-4">
        <span className="flex items-center gap-[5px] text-xs text-muted-foreground"><Clock className="size-3.5" />{note}</span>
        <Button type="button" variant="ghost" size="sm" onClick={async () => { await send({ t: 'logout' }); await refresh(); }}>Log out</Button>
      </footer>
    </AuthFrame>
  );
}
