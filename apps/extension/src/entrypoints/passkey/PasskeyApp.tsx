import { useEffect, useRef, useState } from 'react';
import { QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Loader2, X } from 'lucide-react';
import { Button } from '@vaulty/ui/primitives/button';
import { cn } from '@vaulty/ui/lib/utils';
import { ItemTile } from '@/app/components/vaulty/item-tile';
import { send, type PkChoice, type PkView } from '@/lib/messages';
import { queryClient, settingsQ, startLiveSync } from '@/app/lib/queries';
import { useTheme } from '@/app/lib/theme';
import { Brand } from '@/app/components/AuthShell';
import { PasswordGate } from '@/app/components/PasswordGate';
import { Unlock } from '@/app/screens/Unlock';
import { Login } from '@/app/screens/Login';
import { inCard, useSeen } from './card';

const params = new URLSearchParams(location.search);
const req = params.get('req') ?? '';
/** Set when the card handed over to this window for the master password: the row that was chosen there. */
const handedOver = params.has('pick') ? Number(params.get('pick')) || 0 : null;

function decide(action: 'approve' | 'cancel' | 'fallback', choice?: PkChoice | null) {
  return send({ t: 'pkDecide', req, action, cipherId: choice?.id ?? null, credentialId: choice?.credentialId ?? null });
}
const cancel = () => void decide('cancel').catch(() => {});
/** The master password is only ever typed in a Vaulty window: a page can move the focus away from its card while you type. */
const popout = (pick: number | null) => send({ t: 'pkPopout', req, pick });

/** The prompt takes focus from the page, so a key already on its way must not approve anything. */
function useReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => { const t = setTimeout(() => setReady(true), 600); return () => clearTimeout(t); }, []);
  return ready;
}

function useKeys(onKey: (e: KeyboardEvent) => void) {
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
}

const CloseButton = ({ className }: { className?: string }) =>
  inCard ? <Button variant="ghost" size="icon" aria-label="Close" className={className} onClick={cancel}><X /></Button> : null;

/** Lime top for a new passkey. */
function SaveHeader({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <header className="bg-brand px-3.5 pb-4 pt-3.5 text-brand-foreground">
      <div className="flex h-7 items-center gap-2">
        <Brand size={24} /><span className="flex-1 font-display text-sm font-bold">Vaulty</span>
        <CloseButton className="-mr-1 hover:bg-brand-foreground/10" />
      </div>
      <h1 className="mt-3 font-display text-xl font-bold leading-[1.1] [overflow-wrap:anywhere]">{title}</h1>
      <p className="mt-1.5 text-xs text-brand-foreground-muted">{children}</p>
    </header>
  );
}

function Header({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <header className="flex items-start gap-3 px-3.5 pt-3.5">
      <span aria-hidden className="flex size-11 shrink-0 -rotate-6 items-center justify-center rounded-[13px] bg-brand text-brand-foreground"><KeyRound className="size-5" /></span>
      <div className="min-w-0 flex-1">
        <h1 className="mt-0.5 font-display text-lg font-bold leading-tight">{title}</h1>
        <p className="mt-[3px] text-sm text-muted-foreground [overflow-wrap:anywhere]">{children}</p>
      </div>
      <CloseButton className="-mr-1 -mt-1" />
    </header>
  );
}

const Requester = ({ view }: { view: PkView }) => <p className="text-center text-2xs text-muted-foreground [overflow-wrap:anywhere]">Requested by <span data-testid="pk-full-origin">{view.origin}</span></p>;

function Choices({ view }: { view: PkView }) {
  const [selected, setSelected] = useState(handedOver ?? 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const create = view.kind === 'create';
  // For create, the last entry is "new login"; for get, entries are the passkeys on file.
  const entries: (PkChoice | null)[] = create ? [...view.choices, null] : view.choices;
  const at = Math.min(selected, entries.length - 1);
  const pick = entries[at] ?? null;
  const needsPassword = view.mustVerify || !!pick?.reprompt;
  const [gate, setGate] = useState(handedOver !== null && needsPassword);
  const ready = useReady();
  const { ref, seen } = useSeen();

  const attempt = async (act: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { if (await seen()) await act(); else setError('Something on the page is covering this card. Try again.'); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  const go = async (opened = false) => {
    if (!ready || !entries.length) return;
    if (needsPassword && !opened) { if (inCard) await attempt(() => popout(at)); else setGate(true); return; }
    await attempt(() => decide('approve', pick));
  };

  useKeys((e) => {
    if (gate) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setSelected(Math.min(at + 1, entries.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSelected(Math.max(at - 1, 0)); }
    else if (e.key === 'Enter' && !(e.target as Element).closest?.('button:not([role=radio])')) { e.preventDefault(); void go(); }
    else if (e.key === 'Escape') cancel();
  });

  const browserInstead = <Button variant="ghost" size="sm" className="font-medium text-muted-foreground" onClick={() => void attempt(() => decide('fallback'))} title="Hand this request to the browser">Use browser instead</Button>;
  return (
    <section ref={ref} aria-label={create ? 'Save passkey' : 'Passkey sign-in'} className="flex min-h-0 flex-1 flex-col">
      {create
        ? <SaveHeader title={<>Save a passkey for <span data-testid="pk-origin">{view.rpId}</span>?</>}>For <b className="font-semibold">{view.userName || 'your account'}</b>. It syncs to your devices with your vault.</SaveHeader>
        : <Header title="Sign in with a passkey"><span data-testid="pk-origin">{view.rpId}</span> wants to confirm it’s you</Header>}

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 px-3.5 pb-3 pt-3">
        <div role="radiogroup" aria-label={create ? 'Where to save' : 'Choose a passkey'} className={cn('flex flex-col gap-0.5 overflow-auto rounded-xl border border-border bg-card p-1', inCard ? 'max-h-[206px]' : 'min-h-0')}>
          {entries.map((c, i) => {
            const on = i === at;
            return (
              <button
                key={c ? `${c.id}:${c.credentialId}` : 'new'}
                type="button" role="radio" aria-checked={on} data-testid="pk-choice"
                onClick={() => setSelected(i)} onDoubleClick={() => void go()}
                className={cn('flex min-h-12 w-full shrink-0 items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors duration-150', on ? 'bg-accent' : 'hover:bg-accent')}
              >
                <ItemTile type="login" name={c?.label ?? '+'} emphasis={!!c} size="sm" className="size-8" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{c ? c.label : 'New login'}</span>
                  <span className="block truncate text-xs text-muted-foreground">{c ? (create ? `Add to ${c.sub}` : c.sub) : `Named after ${view.rpName || view.rpId}`}</span>
                </span>
                <span aria-hidden className={cn('size-[18px] shrink-0 rounded-full', on ? 'border-[5px] border-foreground' : 'border-[1.5px] border-input')} />
              </button>
            );
          })}
          {!entries.length && <p className="py-6 text-center text-base text-muted-foreground">No passkeys saved for this site.</p>}
        </div>

        {gate && <div className="-mx-4"><PasswordGate id={pick?.id ?? 'new'} hint={view.mustVerify ? `${view.rpId} wants proof that it is you.` : undefined}
          verify={(password) => send({ t: 'pkVerify', req, cipherId: pick?.id ?? null, password })} onOpen={() => void go(true)} /></div>}
        {error && <p role="alert" className="text-xs text-destructive-text">{error}</p>}
        {inCard && needsPassword && <p className="text-xs text-muted-foreground">Next, Vaulty opens a window for your master password.</p>}

        {create ? (
          <>
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={cancel}>Not now</Button>
              <Button className="flex-[1.6]" disabled={busy || !ready} onClick={() => void go()} data-testid="pk-approve">{busy ? <Loader2 className="animate-spin" /> : <KeyRound className="text-brand-on-primary" />}Save passkey</Button>
            </div>
            <div className="flex justify-center">{browserInstead}</div>
          </>
        ) : (
          <>
            <Button size="lg" className="w-full" disabled={busy || !ready || !entries.length} onClick={() => void go()} data-testid="pk-approve">
              {busy && <Loader2 className="animate-spin" />}<span className="truncate">{pick ? `Continue as ${pick.sub || pick.label}` : 'Sign in'}</span>
            </Button>
            <div className="flex justify-between"><Button variant="ghost" size="sm" onClick={cancel}>Cancel</Button>{browserInstead}</div>
          </>
        )}
        <Requester view={view} />
      </div>
    </section>
  );
}

/** The site already has a passkey from this vault, so it would turn a second one down. */
function AlreadySaved({ view, item }: { view: PkView; item: PkChoice }) {
  const ready = useReady();
  const { ref, seen } = useSeen();
  useKeys((e) => { if (e.key === 'Escape') cancel(); });
  return (
    <section ref={ref} aria-label="Passkey already saved" className="flex min-h-0 flex-1 flex-col">
      <Header title="You already have this passkey"><span data-testid="pk-origin">{view.rpId}</span> allows one per vault</Header>
      <div className="flex flex-col gap-2.5 px-3.5 pb-3 pt-3">
        <div data-testid="pk-existing" className="flex min-h-12 items-center gap-3 rounded-xl border border-border bg-card p-3">
          <ItemTile type="login" name={item.label} emphasis size="sm" className="size-8" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{item.label}</span>
            <span className="block truncate text-xs text-muted-foreground">{item.sub}</span>
          </span>
        </div>
        <p className="text-sm text-muted-foreground">Sign in with it instead. To replace it, remove it from your account on the site first, then add a new one.</p>
        <Button size="lg" className="w-full" disabled={!ready} onClick={() => void decide('approve').catch(() => {})} data-testid="pk-approve">OK</Button>
        <Button variant="ghost" size="sm" className="self-center font-medium text-muted-foreground" onClick={() => void seen().then((ok) => ok && decide('fallback')).catch(() => {})} title="Hand this request to the browser">Use browser instead</Button>
        <Requester view={view} />
      </div>
    </section>
  );
}

function LockedCard({ view }: { view: PkView }) {
  const ready = useReady();
  const { ref, seen } = useSeen();
  const unlock = async () => { if (ready && (await seen())) await popout(null).catch(() => {}); };
  useKeys((e) => { if (e.key === 'Escape') cancel(); });
  return (
    <section ref={ref} aria-label="Vaulty is locked">
      <Header title="Vaulty is locked"><span data-testid="pk-origin">{view.rpId}</span> {view.kind === 'create' ? 'wants to save a passkey' : 'wants to confirm it’s you'}</Header>
      <div className="flex flex-col gap-2.5 px-3.5 pb-3 pt-3">
        <Button size="lg" className="w-full" disabled={!ready} onClick={() => void unlock()} data-testid="pk-unlock">Unlock Vaulty</Button>
        <div className="flex justify-between">
          <Button variant="ghost" size="sm" onClick={cancel}>Cancel</Button>
          <Button variant="ghost" size="sm" className="font-medium text-muted-foreground" onClick={() => void seen().then((ok) => ok && decide('fallback')).catch(() => {})}>Use browser instead</Button>
        </div>
        <Requester view={view} />
      </div>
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

  if (q.isPending) return inCard ? null : <div className="grid h-full place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>;
  if (q.isError) return <p className="grid h-full place-items-center p-6 text-center text-base text-muted-foreground">{q.error.message}</p>;
  const v = q.data;
  if (v.status !== 'unlocked') {
    if (inCard) return <LockedCard view={v} />;
    return <div className="h-full overflow-auto">{v.status === 'locked' ? <Unlock /> : <Login />}</div>;
  }
  return <div className={cn('flex flex-col', !inCard && 'animate-in-fast h-full')}>{v.existing ? <AlreadySaved view={v} item={v.existing} /> : <Choices view={v} />}</div>;
}

/** Keeps the request alive while the card is on the page, and tells the page how tall the card is. */
function CardFrame({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const port = chrome.runtime.connect({ name: `pk:${req}` });
    const ro = new ResizeObserver(() => {
      const height = Math.ceil(box.current?.getBoundingClientRect().height ?? 0);
      if (height > 0) void send({ t: 'pkSize', req, height }).catch(() => {});
    });
    ro.observe(box.current!);
    return () => { ro.disconnect(); port.disconnect(); };
  }, []);
  return <div ref={box}>{children}</div>;
}

export function PasskeyApp() {
  return <QueryClientProvider client={queryClient}>{inCard ? <CardFrame><Body /></CardFrame> : <Body />}</QueryClientProvider>;
}
