import { useEffect, useState } from 'react';
import { QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fingerprint, KeyRound, Loader2, Plus, ShieldCheck } from 'lucide-react';
import { Button } from '@vaulty/ui/primitives/button';
import { TooltipProvider } from '@vaulty/ui/primitives/tooltip';
import { send, type PkChoice, type PkView } from '@/lib/messages';
import { queryClient, settingsQ, startLiveSync } from '@/app/lib/queries';
import { useTheme } from '@/app/lib/theme';
import { Unlock } from '@/app/screens/Unlock';
import { Login } from '@/app/screens/Login';

const req = new URLSearchParams(location.search).get('req') ?? '';

function decide(action: 'approve' | 'cancel' | 'fallback', choice?: PkChoice | null) {
  return send({ t: 'pkDecide', req, action, cipherId: choice?.id ?? null, credentialId: choice?.credentialId ?? null });
}

function Site({ view }: { view: PkView }) {
  return (
    <div className="flex items-center gap-3">
      <span className="bg-primary/10 text-primary grid size-10 shrink-0 place-items-center rounded-xl"><Fingerprint size={20} /></span>
      <div className="min-w-0">
        <h1 className="text-[15px] leading-tight font-semibold tracking-tight">
          {view.kind === 'create' ? 'Save a passkey' : 'Sign in with a passkey'}
        </h1>
        <p data-testid="pk-origin" className="text-muted-foreground truncate text-xs">{view.rpId}</p>
      </div>
    </div>
  );
}

function Choices({ view }: { view: PkView }) {
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);
  const create = view.kind === 'create';
  // For create, the last entry is "new login"; for get, entries are the passkeys on file.
  const entries: (PkChoice | null)[] = create ? [...view.choices, null] : view.choices;
  const pick = entries[Math.min(selected, entries.length - 1)] ?? null;

  const go = async () => {
    if (busy) return;
    setBusy(true);
    await decide('approve', pick).catch(() => setBusy(false));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSelected((i) => Math.min(i + 1, entries.length - 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setSelected((i) => Math.max(i - 1, 0)); }
      else if (e.key === 'Enter') { e.preventDefault(); void go(); }
      else if (e.key === 'Escape') void decide('cancel');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <>
      <Site view={view} />
      <p className="text-muted-foreground text-[13px]">
        {create
          ? <>Choose where to store the passkey for <b className="text-foreground">{view.userName || 'your account'}</b>.</>
          : <>Choose a passkey to sign in to <b className="text-foreground">{view.rpId}</b>.</>}
      </p>
      <div role="listbox" aria-label={create ? 'Where to save' : 'Passkeys'} className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-auto px-1">
        {entries.map((c, i) => (
          <button
            key={c ? `${c.id}:${c.credentialId}` : 'new'}
            role="option" aria-selected={i === selected} data-testid="pk-choice"
            onClick={() => setSelected(i)} onDoubleClick={() => void go()}
            className="hover:bg-accent aria-selected:bg-accent flex h-12 w-full items-center gap-3 rounded-lg px-2 text-left transition-colors"
          >
            <span className="bg-muted text-muted-foreground grid size-8 shrink-0 place-items-center rounded-lg">
              {c ? <KeyRound size={15} /> : <Plus size={15} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">{c ? c.label : 'Create a new login'}</span>
              <span className="text-muted-foreground block truncate text-xs">{c ? c.sub : `Named after ${view.rpName || view.rpId}`}</span>
            </span>
          </button>
        ))}
        {!entries.length && <p className="text-muted-foreground py-6 text-center text-sm">No passkeys saved for this site.</p>}
      </div>
      <div className="flex items-center justify-between gap-2 pt-1">
        <Button variant="ghost" size="sm" onClick={() => void decide('fallback')} title="Hand this request to Chrome instead">Use another method</Button>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void decide('cancel')}>Cancel</Button>
          <Button size="sm" disabled={busy || !entries.length} onClick={() => void go()} data-testid="pk-approve">
            {busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
            {create ? 'Save passkey' : 'Sign in'}
          </Button>
        </div>
      </div>
      <p className="text-muted-foreground -mt-1 text-center text-[11px]">Requested by <span data-testid="pk-full-origin">{view.origin}</span></p>
    </>
  );
}

function Body() {
  const qc = useQueryClient();
  const settings = useQuery(settingsQ);
  useTheme(settings.data?.theme ?? 'system');
  const q = useQuery({ queryKey: ['pk', req], queryFn: () => send<PkView>({ t: 'pkRequest', req }), retry: false });

  useEffect(() => startLiveSync(), []);
  useEffect(() => { void qc.invalidateQueries({ queryKey: ['pk', req] }); }, [qc]);

  if (q.isPending) return <div className="grid h-full place-items-center"><Loader2 className="text-muted-foreground animate-spin" /></div>;
  if (q.isError) return <p className="text-muted-foreground grid h-full place-items-center p-6 text-center text-sm">{q.error.message}</p>;
  const v = q.data;
  if (v.status === 'locked') return <div className="h-full overflow-auto"><Unlock /></div>;
  if (v.status === 'loggedOut') return <div className="h-full overflow-auto"><Login /></div>;
  return <div className="animate-in-fast flex h-full flex-col gap-3 p-5"><Choices view={v} /></div>;
}

export function PasskeyApp() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider><Body /></TooltipProvider>
    </QueryClientProvider>
  );
}
