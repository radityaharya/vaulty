import { useState } from 'react';
import { ArrowRight, Loader2, ShieldCheck } from 'lucide-react';
import { send } from '@/lib/messages';
import { TwoFactorProvider } from '@vaulty/core/api/client';
import { Button } from '@vaulty/ui/primitives/button';
import { Input } from '@vaulty/ui/primitives/input';
import { Label } from '@vaulty/ui/primitives/label';
import { Switch } from '@vaulty/ui/primitives/switch';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { settingsQ } from '../lib/queries';

type Tf = { providers: number[]; data: Record<string, any> };
const NAMES: Record<number, string> = { 0: 'Authenticator app', 1: 'Email', 2: 'Duo', 3: 'YubiKey', 7: 'Security key', 8: 'Recovery code' };
const SUPPORTED = [0, 1, 8];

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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await send<{ ok: true } | { ok: false; twoFactor: Tf }>({
        t: 'login', email, password,
        twoFactor: tf ? { provider, token: code.trim(), remember } : undefined,
      });
      if (res.ok) { setPassword(''); await refresh(); return; }
      const first = res.twoFactor.providers.find((p) => SUPPORTED.includes(p));
      setTf(res.twoFactor);
      setProvider(first ?? res.twoFactor.providers[0] ?? 0);
      setCode('');
      if (tf) setError('That code was not accepted. Try again.');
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

  const host = !settings ? '' : (() => { try { return new URL(settings!.serverUrl).host; } catch { return settings?.serverUrl ?? ''; } })();

  return (
    <form onSubmit={submit} className="animate-in-fast flex min-h-full flex-col justify-center gap-5 px-6 py-8">
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground"><ShieldCheck size={20} /></span>
        <h1 className="text-lg font-semibold tracking-tight">{tf ? 'Two-step verification' : 'Log in to Vaulty'}</h1>
        <p className="text-muted-foreground text-xs">{tf ? NAMES[provider] ?? 'Verification required' : host}</p>
      </div>

      {!tf ? (
        <div className="flex flex-col gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" autoFocus autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pw">Master password</Label>
            <Input id="pw" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {tf.providers.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {tf.providers.map((p) => (
                <Button key={p} type="button" size="sm" variant={p === provider ? 'default' : 'outline'} disabled={!SUPPORTED.includes(p)}
                  onClick={() => { setProvider(p); setError(''); }}>
                  {NAMES[p] ?? `Method ${p}`}
                </Button>
              ))}
            </div>
          )}
          {SUPPORTED.includes(provider) ? (
            <>
              {provider === TwoFactorProvider.Email && (
                <Button type="button" variant="outline" size="sm" onClick={sendMail}>{mailSent ? 'Code sent. Send again' : 'Email me a code'}</Button>
              )}
              <div className="grid gap-1.5">
                <Label htmlFor="code">{provider === TwoFactorProvider.RecoveryCode ? 'Recovery code' : 'Verification code'}</Label>
                <Input id="code" autoFocus autoComplete="one-time-code" inputMode={provider === 8 ? 'text' : 'numeric'} required
                  className="font-mono tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} />
              </div>
              <label className="text-muted-foreground flex items-center justify-between text-xs">
                Remember this device
                <Switch checked={remember} onCheckedChange={setRemember} />
              </label>
            </>
          ) : (
            <p className="text-muted-foreground text-xs">This method is not supported yet. Pick another one or use a recovery code.</p>
          )}
        </div>
      )}

      {error && <p role="alert" className="text-destructive text-xs">{error}</p>}

      <div className="flex flex-col gap-2">
        <Button type="submit" disabled={busy || (!!tf && !SUPPORTED.includes(provider))}>
          {busy ? <Loader2 className="animate-spin" /> : null}
          {tf ? 'Verify' : 'Continue'}
          {!busy && <ArrowRight />}
        </Button>
        {tf && <Button type="button" variant="ghost" size="sm" onClick={() => { void send({ t: 'cancelLogin' }); setTf(null); setError(''); }}>Back</Button>}
      </div>
    </form>
  );
}
