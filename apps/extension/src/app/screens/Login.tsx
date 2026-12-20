import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown, Loader2, Lock, MailCheck, ShieldCheck, Server } from 'lucide-react';
import { send } from '@/lib/messages';
import { TwoFactorProvider } from '@vaulty/core/api/client';
import { Button } from '@vaulty/ui/primitives/button';
import { Input } from '@vaulty/ui/primitives/input';
import { Switch } from '@vaulty/ui/primitives/switch';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { settingsQ } from '../lib/queries';
import { AuthFrame, FormField, PasswordInput, TextInput, openSettings } from '../components/AuthShell';
import { CodeBoxes } from '../components/CodeBoxes';

type Tf = { providers: number[]; data: Record<string, any> };
const NAMES: Record<number, string> = { 0: 'Authenticator app', 1: 'Email', 2: 'Duo', 3: 'YubiKey', 6: 'Duo (organization)', 7: 'Security key', 8: 'Recovery code' };
const SUPPORTED = [0, 1, 2, 3, 6, 7, 8];
const EXTERNAL = [2, 6, 7];
const withRecovery = (p: number[]) => (p.includes(8) ? p : [...p, 8]);

export function Login() {
  const qc = useQueryClient();
  const { data: settings } = useQuery(settingsQ);
  const refresh = () => qc.invalidateQueries();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [tf, setTf] = useState<Tf | null>(null);
  const [provider, setProvider] = useState<number>(0);
  const [code, setCode] = useState('');
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mailSent, setMailSent] = useState(false);
  const inFlight = useRef(false);

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const res = await send<{ ok: true } | { ok: false; twoFactor: Tf }>({
        t: 'login', email, password,
        twoFactor: tf ? { provider, token: code.trim(), remember } : undefined,
      });
      if (res.ok) { setPassword(''); await refresh(); return; }
      const providers = withRecovery(res.twoFactor.providers);
      setTf({ ...res.twoFactor, providers });
      setProvider(res.twoFactor.providers.find((p) => SUPPORTED.includes(p)) ?? providers[0] ?? 0);
      setCode('');
      if (tf) setError('That code was not accepted. Try again.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function external() {
    setBusy(true);
    setError('');
    try {
      const res = await send<{ ok: true } | { ok: false; twoFactor: Tf }>({ t: 'externalTwoFactor', provider: provider as 2 | 6 | 7, remember });
      if (res.ok) { setPassword(''); await refresh(); return; }
      setTf({ ...res.twoFactor, providers: withRecovery(res.twoFactor.providers) });
      setError('That was not accepted. Try again.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function sendMail() {
    setError('');
    try { await send({ t: 'sendEmailCode' }); setMailSent(true); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  const boxMode = !!tf && (provider === TwoFactorProvider.Authenticator || provider === TwoFactorProvider.Email);
  useEffect(() => {
    if (boxMode && code.length === 6) void submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  const host = !settings ? '' : (() => { try { return new URL(settings.serverUrl).host; } catch { return settings.serverUrl; } })();
  const createUrl = settings ? `${settings.serverUrl.replace(/\/+$/, '')}/#/register` : undefined;

  if (tf) {
    const boxes = boxMode;
    const external_ = EXTERNAL.includes(provider);
    const others = tf.providers.filter((p) => p !== provider && SUPPORTED.includes(p));
    return (
      <AuthFrame>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <header className="flex items-center gap-2 px-3 pt-3">
            <button type="button" aria-label="Back to log in" onClick={() => { void send({ t: 'cancelLogin' }); setTf(null); setCode(''); setError(''); }}
              className="inline-flex size-8 items-center justify-center rounded-sm hover:bg-accent"><ArrowLeft className="size-4" /></button>
            <span className="flex-1" />
            <span className="text-xs font-medium text-muted-foreground">Step 2 of 2</span>
            <span aria-hidden className="mr-1.5 flex gap-1"><i className="h-1 w-4 rounded-full bg-foreground" /><i className="h-1 w-4 rounded-full bg-foreground" /></span>
          </header>

          <div className="px-5 pt-[18px]">
            <span aria-hidden className="flex size-[52px] -rotate-6 items-center justify-center rounded-[15px] bg-brand text-brand-foreground"><ShieldCheck className="size-6" /></span>
            <h1 className="mt-[18px] font-display text-[26px] font-bold leading-[1.1]">
              {boxes ? 'Enter the 6-digit code' : external_ ? 'Confirm it\u2019s you' : provider === TwoFactorProvider.RecoveryCode ? 'Use a recovery code' : 'Verify with your YubiKey'}
            </h1>
            <p data-testid="auth-subtitle" className="mt-2 text-[13px] text-muted-foreground">
              {NAMES[provider] ?? 'Verification required'} for <b className="font-semibold text-foreground">{email}</b>
            </p>
          </div>

          <div className="px-5 pt-[22px]">
            {boxes ? (
              <>
                <CodeBoxes value={code} onChange={(v) => { setCode(v); setError(''); }} invalid={!!error} />
                <p className="mt-2.5 text-xs text-muted-foreground">Paste works too. We submit once all six digits are in.</p>
              </>
            ) : external_ ? (
              <Button type="button" data-testid="tf-launch" size="lg" className="w-full" disabled={busy} onClick={() => void external()}>
                {busy && <Loader2 className="animate-spin" />}
                {provider === TwoFactorProvider.WebAuthn ? 'Use security key' : 'Continue with Duo'}
              </Button>
            ) : (
              <FormField id="code" label={provider === TwoFactorProvider.RecoveryCode ? 'Recovery code' : 'YubiKey'}>
                <Input id="code" autoFocus autoComplete="one-time-code" required spellCheck={false} className="font-mono tracking-widest"
                  placeholder={provider === TwoFactorProvider.Yubikey ? 'Touch your YubiKey' : undefined}
                  value={code} onChange={(e) => { setCode(e.target.value); setError(''); }} />
              </FormField>
            )}
            {error && <p role="alert" className="mt-2.5 text-xs text-destructive-text">{error}</p>}
          </div>

          <div className="px-5 pt-[18px]">
            <div className="flex items-center gap-2.5 rounded-xl border border-border bg-card py-3 pl-3.5 pr-3">
              <label htmlFor="remember" className="flex-1">
                <div className="text-[13px] font-semibold">Remember this device</div>
                <div className="text-xs text-muted-foreground">Skip codes here for 30 days</div>
              </label>
              <Switch id="remember" aria-label="Remember this device" checked={remember} onCheckedChange={setRemember} />
            </div>
          </div>

          <span className="flex-1" />
          <div className="flex flex-col gap-2 px-4 pb-4">
            {!external_ && (
              <Button type="submit" variant="default" size="lg" className="w-full" disabled={busy || code.length < (boxes ? 6 : 1)}>
                {busy && <Loader2 className="animate-spin" />}Verify
              </Button>
            )}
            <div className="flex flex-wrap justify-between gap-1">
              {provider === TwoFactorProvider.Email && (
                <Button type="button" variant="ghost" size="sm" onClick={sendMail}>{mailSent ? <><MailCheck />Sent. Send again</> : 'Email me a code'}</Button>
              )}
              {others.map((p) => (
                <Button key={p} type="button" variant="ghost" size="sm" onClick={() => { setProvider(p); setCode(''); setError(''); }}>
                  {p === TwoFactorProvider.RecoveryCode ? 'Use a recovery code' : `Use ${NAMES[p]?.toLowerCase() ?? `method ${p}`}`}
                </Button>
              ))}
            </div>
          </div>
        </form>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame>
      <section className="relative mx-3 mt-3 flex h-[196px] flex-col overflow-hidden rounded-2xl bg-brand px-4 pb-5 pt-4 text-brand-foreground">
        <div className="flex items-center gap-[9px]">
          <span aria-hidden className="flex size-[30px] items-center justify-center rounded-[9px] bg-tile text-brand"><Lock className="size-[15px]" /></span>
          <span className="font-display text-[17px] font-bold">Vaulty</span>
          <span className="flex-1" />
          <button type="button" onClick={openSettings} aria-label={`Server ${host}. Change in settings`}
            className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-brand-foreground/10 px-2.5 text-xs font-medium hover:bg-brand-foreground/15">
            <Server className="size-3.5" />{host}<ChevronDown className="size-3" />
          </button>
        </div>
        <span className="flex-1" />
        <h1 className="font-display text-[34px] font-bold leading-none">Welcome<br />back.</h1>
        <p data-testid="auth-subtitle" className="mt-2 text-[13px] text-[#2E3A10]">Log in to unlock your vault.</p>
      </section>

      <form onSubmit={submit} className="flex flex-col gap-3 px-4 pt-[18px]">
        <FormField id="email" label="Email">
          <TextInput id="email" type="email" autoFocus autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </FormField>
        <FormField id="pw" label="Master password" error={error}>
          <PasswordInput id="pw" autoComplete="current-password" required placeholder="Your master password" aria-invalid={!!error}
            aria-describedby={error ? 'pw-error' : undefined} value={password} onChange={(e) => setPassword(e.target.value)} />
        </FormField>
        <Button type="submit" size="lg" className="mt-1 w-full" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : null}Continue{!busy && <ArrowRight />}
        </Button>
      </form>

      <span className="flex-1" />
      <footer className="flex items-center justify-between px-4 pb-4 text-xs">
        <span className="flex items-center gap-[5px] text-muted-foreground"><ShieldCheck className="size-3.5" />End-to-end encrypted</span>
        {createUrl && <a href={createUrl} target="_blank" rel="noreferrer" className="font-semibold hover:underline">Create account</a>}
      </footer>
    </AuthFrame>
  );
}
