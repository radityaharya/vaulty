import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { send } from '@/lib/messages';
import { Button } from '@vaulty/ui/primitives/button';
import { Input } from '@vaulty/ui/primitives/input';

/** Shown in place of an item that asks for the master password. The background checks it and opens the item for a few minutes. */
export function PasswordGate({ id, verify, hint = 'This item asks for it before it can be used.', onOpen }: { id: string; verify?: (password: string) => Promise<unknown>; hint?: string; onOpen?: () => void }) {
  const qc = useQueryClient();
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    setError('');
    try {
      await (verify ? verify(pw) : send({ t: 'grantItem', id, password: pw }));
      setPw('');
      await qc.invalidateQueries({ queryKey: ['cipher', id] });
      onOpen?.();
    } catch (err) { setPw(''); setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} data-testid="password-gate" className="mx-4 grid gap-2 rounded-xl border border-border bg-card p-4">
      <label htmlFor={`gate-${id}`} className="text-[13px] font-semibold">Enter your master password</label>
      <p className="text-xs text-muted-foreground">{hint}</p>
      <div className="flex gap-2">
        <Input id={`gate-${id}`} type="password" autoFocus autoComplete="off" value={pw} aria-invalid={!!error} onChange={(e) => setPw(e.target.value)} />
        <Button type="submit" disabled={busy || !pw}>{busy && <Loader2 className="animate-spin" />}Continue</Button>
      </div>
      {error && <p role="alert" className="text-xs text-destructive-text">{error}</p>}
    </form>
  );
}
