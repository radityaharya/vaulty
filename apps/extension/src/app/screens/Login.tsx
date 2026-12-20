import { useState } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import { send } from '@/lib/messages';
import { TwoFactorProvider } from '@vaulty/core/api/client';
import { Button } from '@vaulty/ui/primitives/button';
import { Input } from '@vaulty/ui/primitives/input';
import { Label } from '@vaulty/ui/primitives/label';
import { Switch } from '@vaulty/ui/primitives/switch';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { settingsQ } from '../lib/queries';
import { AuthShell } from '../components/AuthShell';

type Tf = { providers: number[]; data: Record<string, any> };
const NAMES: Record<number, string> = { 0: 'Authenticator app', 1: 'Email', 2: 'Duo', 3: 'YubiKey', 6: 'Duo (organization)', 7: 'Security key', 8: 'Recovery code' };
const SUPPORTED = [0, 1, 2, 3, 6, 7, 8];
const EXTERNAL = [2, 6, 7];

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
      // The server never lists the recovery code, but it is always accepted as a way in.
      const providers = res.twoFactor.providers.includes(8) ? res.twoFactor.providers : [...res.twoFactor.providers, 8];
      setTf({ ...res.twoFactor, providers });
      setProvider(first ?? providers[0] ?? 0);
      setCode('');
      if (tf) setError('That code was not accepted. Try again.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function external() {
    setBusy(true);
    setError('');
    try {
      const res = await send<{ ok: true } | { ok: false; twoFactor: Tf }>({ t: 'externalTwoFactor', provider: provider as 2 | 6 | 7, remember });
      if (res.ok) { setPassword(''); await refresh(); return; }
      setTf({ ...res.twoFactor, providers: res.twoFactor.providers.includes(8) ? res.twoFactor.providers : [...res.twoFactor.providers, 8] });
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

  const host = !settings ? '' : (() => { try { return new URL(settings!.serverUrl).host; } catch { return settings?.serverUrl ?? ''; } })();

  return (
    <AuthShell title={tf ? 'Two-step verification' : 'Log in to Vaulty'} subtitle={tf ? NAMES[provider] ?? 'Verification required' : host} onSubmit={submit}>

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
              {EXTERNAL.includes(provider) ? (
                <Button type="button" data-testid="tf-launch" disabled={busy} onClick={() => void external()}>
                  {busy ? <Loader2 className="animate-spin" /> : null}
                  {provider === TwoFactorProvider.WebAuthn ? 'Use security key' : 'Continue with Duo'}
                </Button>
              ) : (
                <div className="grid gap-1.5">
                  <Label htmlFor="code">{provider === TwoFactorProvider.RecoveryCode ? 'Recovery code' : provider === TwoFactorProvider.Yubikey ? 'YubiKey' : 'Verification code'}</Label>
                  <Input id="code" autoFocus autoComplete="one-time-code" inputMode={provider === 8 || provider === 3 ? 'text' : 'numeric'} required
                    placeholder={provider === TwoFactorProvider.Yubikey ? 'Touch your YubiKey' : undefined}
                    className="font-mono tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} />
                </div>
              )}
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
        <Button type="submit" className={tf && EXTERNAL.includes(provider) ? 'hidden' : undefined} disabled={busy || (!!tf && !SUPPORTED.includes(provider))}>
          {busy ? <Loader2 className="animate-spin" /> : null}
          {tf ? 'Verify' : 'Continue'}
          {!busy && <ArrowRight />}
        </Button>
        {tf && <Button type="button" variant="ghost" size="sm" onClick={() => { void send({ t: 'cancelLogin' }); setTf(null); setError(''); }}>Back</Button>}
      </div>
    </AuthShell>
  );
}
