import { useEffect, useState } from 'react';
import { QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fingerprint, Loader2 } from 'lucide-react';
import { Button } from '@vaulty/ui/primitives/button';
import { cn } from '@vaulty/ui/lib/utils';
import { ItemTile } from '@/app/components/vaulty/item-tile';
import { send, type PkChoice, type PkView } from '@/lib/messages';
import { queryClient, settingsQ, startLiveSync } from '@/app/lib/queries';
import { useTheme } from '@/app/lib/theme';
import { PasswordGate } from '@/app/components/PasswordGate';
import { Unlock } from '@/app/screens/Unlock';
import { Login } from '@/app/screens/Login';

const req = new URLSearchParams(location.search).get('req') ?? '';

function decide(action: 'approve' | 'cancel' | 'fallback', choice?: PkChoice | null) {
  return send({ t: 'pkDecide', req, action, cipherId: choice?.id ?? null, credentialId: choice?.credentialId ?? null });
}

function Choices({ view }: { view: PkView }) {
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);
  const [gate, setGate] = useState(false);
  // The window takes focus from the page, so a key already on its way must not approve anything.
  const [ready, setReady] = useState(false);
  useEffect(() => { const t = setTimeout(() => setReady(true), 600); return () => clearTimeout(t); }, []);
  const create = view.kind === 'create';
  // For create, the last entry is "new login"; for get, entries are the passkeys on file.
  const entries: (PkChoice | null)[] = create ? [...view.choices, null] : view.choices;
  const pick = entries[Math.min(selected, entries.length - 1)] ?? null;

  const go = async (opened = false) => {
    if (busy || !ready) return;
    if ((view.mustVerify || pick?.reprompt) && !opened) { setGate(true); return; }
    setBusy(true);
    await decide('approve', pick).catch(() => setBusy(false));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (gate) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); setSelected((i) => Math.min(i + 1, entries.length - 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setSelected((i) => Math.max(i - 1, 0)); }
      else if (e.key === 'Enter') { e.preventDefault(); void go(); }
      else if (e.key === 'Escape') void decide('cancel');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <section aria-label={create ? 'Save passkey' : 'Passkey sign-in'} className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-start gap-3">
        <span aria-hidden className="flex size-11 shrink-0 -rotate-6 items-center justify-center rounded-[13px] bg-brand text-brand-foreground"><Fingerprint className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <h1 className="mt-0.5 font-display text-lg font-bold leading-tight">{create ? 'Save a passkey' : 'Sign in with a passkey'}</h1>
          <p className="mt-[3px] text-sm text-muted-foreground">
            <span data-testid="pk-origin">{view.rpId}</span>{create ? ' wants to save a passkey' : ' wants to confirm it\u2019s you'}
          </p>
        </div>
      </div>

      <p className="mt-3 text-sm text-muted-foreground">
        {create
          ? <>Choose where to store the passkey for <b className="font-semibold text-foreground">{view.userName || 'your account'}</b>.</>
          : <>Choose a passkey to sign in to <b className="font-semibold text-foreground">{view.rpId}</b>.</>}
      </p>

      <div role="radiogroup" aria-label={create ? 'Where to save' : 'Choose a passkey'} className="mt-3 flex min-h-0 flex-col gap-0.5 overflow-auto rounded-xl border border-border bg-card p-1">
        {entries.map((c, i) => {
          const on = i === selected;
          return (
            <button
              key={c ? `${c.id}:${c.credentialId}` : 'new'}
              type="button" role="radio" aria-checked={on} data-testid="pk-choice"
              onClick={() => setSelected(i)} onDoubleClick={() => void go()}
              className={cn('flex min-h-12 w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors duration-150', on ? 'bg-accent' : 'hover:bg-accent')}
            >
              <ItemTile type={c ? 'login' : 'passkey'} name={c?.label ?? 'New'} emphasis={!!c} size="sm" className="size-8" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{c ? c.label : 'Create a new login'}</span>
                <span className="block truncate text-xs text-muted-foreground">{c ? c.sub : `Named after ${view.rpName || view.rpId}`}</span>
              </span>
              <span aria-hidden className={cn('size-[18px] shrink-0 rounded-full', on ? 'border-[5px] border-foreground' : 'border-[1.5px] border-input')} />
            </button>
          );
        })}
        {!entries.length && <p className="py-6 text-center text-base text-muted-foreground">No passkeys saved for this site.</p>}
      </div>

      {gate && <div className="-mx-4 mt-3"><PasswordGate id={pick?.id ?? 'new'} hint={view.mustVerify ? `${view.rpId} wants proof that it is you.` : undefined}
        verify={(password) => send({ t: 'pkVerify', req, cipherId: pick?.id ?? null, password })} onOpen={() => void go(true)} /></div>}
      <Button size="lg" className="mt-3 w-full" disabled={busy || !ready || !entries.length} onClick={() => void go()} data-testid="pk-approve">
        {busy ? <Loader2 className="animate-spin" /> : null}
        {create ? 'Save passkey' : pick ? `Continue as ${pick.label}` : 'Sign in'}
      </Button>
      <div className="mt-1.5 flex justify-between">
        <Button variant="ghost" size="sm" onClick={() => void decide('cancel')}>Cancel</Button>
        <Button variant="ghost" size="sm" className="font-medium text-muted-foreground" onClick={() => void decide('fallback')} title="Hand this request to Chrome instead">Use browser instead</Button>
      </div>
      <p className="mt-2 text-center text-2xs text-muted-foreground">Requested by <span data-testid="pk-full-origin">{view.origin}</span></p>
    </section>
  );
}

/** The site already has a passkey from this vault, so it would turn a second one down. */
function AlreadySaved({ view, item }: { view: PkView; item: PkChoice }) {
  const [ready, setReady] = useState(false);
  useEffect(() => { const t = setTimeout(() => setReady(true), 600); return () => clearTimeout(t); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') void decide('cancel'); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <section aria-label="Passkey already saved" className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-start gap-3">
        <span aria-hidden className="flex size-11 shrink-0 -rotate-6 items-center justify-center rounded-[13px] bg-brand text-brand-foreground"><Fingerprint className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <h1 className="mt-0.5 font-display text-lg font-bold leading-tight">You already have this passkey</h1>
          <p className="mt-[3px] text-sm text-muted-foreground"><span data-testid="pk-origin">{view.rpId}</span> allows one per vault</p>
        </div>
      </div>
      <div data-testid="pk-existing" className="mt-4 flex min-h-12 items-center gap-3 rounded-xl border border-border bg-card p-3">
        <ItemTile type="login" name={item.label} emphasis size="sm" className="size-8" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{item.label}</span>
          <span className="block truncate text-xs text-muted-foreground">{item.sub}</span>
        </span>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">Use it the next time you sign in. To replace it, remove it from your account on the site first, then add a new one.</p>
      <Button size="lg" className="mt-4 w-full" disabled={!ready} onClick={() => void decide('approve')} data-testid="pk-approve">OK</Button>
      <Button variant="ghost" size="sm" className="mt-1.5 self-center font-medium text-muted-foreground" onClick={() => void decide('fallback')} title="Hand this request to Chrome instead">Use browser instead</Button>
      <p className="mt-2 text-center text-2xs text-muted-foreground">Requested by <span data-testid="pk-full-origin">{view.origin}</span></p>
    </section>
  );
}

function Body() {
  const qc = useQueryClient();
  const settings = useQuery(settingsQ);
  useTheme(settings.data?.theme);
  const q = useQuery({ queryKey: ['pk', req], queryFn: () => send<PkView>({ t: 'pkRequest', req }), retry: false });

  useEffect(() => startLiveSync(), []);
  useEffect(() => { void qc.invalidateQueries({ queryKey: ['pk', req] }); }, [qc]);

  if (q.isPending) return <div className="grid h-full place-items-center"><Loader2 className="text-muted-foreground animate-spin" /></div>;
  if (q.isError) return <p className="text-muted-foreground grid h-full place-items-center p-6 text-center text-base">{q.error.message}</p>;
  const v = q.data;
  if (v.status === 'locked') return <div className="h-full overflow-auto"><Unlock /></div>;
  if (v.status === 'loggedOut') return <div className="h-full overflow-auto"><Login /></div>;
  return <div className="animate-in-fast flex h-full flex-col p-4">{v.existing ? <AlreadySaved view={v} item={v.existing} /> : <Choices view={v} />}</div>;
}

export function PasskeyApp() {
  return (
    <QueryClientProvider client={queryClient}>
      <><Body /></>
    </QueryClientProvider>
  );
}
