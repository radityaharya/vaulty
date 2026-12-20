import { useEffect, useState } from 'react';
import { QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Keyboard, Loader2, Lock, Palette, Server, Fingerprint } from 'lucide-react';
import { Button } from '@vaulty/ui/primitives/button';
import { Input } from '@vaulty/ui/primitives/input';
import { Label } from '@vaulty/ui/primitives/label';
import { Switch } from '@vaulty/ui/primitives/switch';
import { TooltipProvider } from '@vaulty/ui/primitives/tooltip';
import { send } from '@/lib/messages';
import type { Settings } from '@/lib/storage';
import { queryClient, settingsQ, startLiveSync, statusQ } from '@/app/lib/queries';
import { useTheme } from '@/app/lib/theme';
import { Toaster, toast } from '@/app/components/toast';
import { Brand } from '@/app/components/AuthShell';

function Segmented<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="bg-muted inline-flex rounded-lg p-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}
          className="text-muted-foreground aria-checked:bg-background aria-checked:text-foreground aria-checked:shadow-sm focus-visible:ring-ring h-7 rounded-md px-3 text-[13px] font-medium transition-colors outline-none focus-visible:ring-2"
        >{o.label}</button>
      ))}
    </div>
  );
}

function Row({ title, hint, children, id }: { title: string; hint?: string; children: React.ReactNode; id?: string }) {
  return (
    <div className="flex items-center justify-between gap-6 px-4 py-3">
      <div className="min-w-0">
        <Label htmlFor={id} className="text-[13px] font-medium">{title}</Label>
        {hint && <p className="text-muted-foreground mt-0.5 text-xs">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Card({ icon: Icon, title, children }: { icon: typeof Lock; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-muted-foreground flex items-center gap-1.5 px-1 text-[11px] font-semibold tracking-wide uppercase"><Icon size={13} />{title}</h2>
      <div className="border-border bg-card divide-border divide-y rounded-xl border">{children}</div>
    </section>
  );
}

const TIMEOUTS = [
  { value: 1, label: '1 min' }, { value: 5, label: '5 min' }, { value: 15, label: '15 min' }, { value: 60, label: '1 hour' }, { value: -1, label: 'Never' },
];
const CLIPBOARD = [{ value: 10, label: '10 s' }, { value: 30, label: '30 s' }, { value: 60, label: '1 min' }, { value: 0, label: 'Never' }];

function ServerUrl({ s, loggedOut }: { s: Settings; loggedOut: boolean }) {
  const qc = useQueryClient();
  const [url, setUrl] = useState(s.serverUrl);
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: (serverUrl: string) => send<Settings>({ t: 'setSettings', patch: { serverUrl } }),
    onSuccess: () => { setError(''); toast('Server saved'); void qc.invalidateQueries(); },
    onError: (e: Error) => setError(e.message),
  });
  useEffect(() => setUrl(s.serverUrl), [s.serverUrl]);
  const dirty = url.trim() !== s.serverUrl;
  return (
    <div className="px-4 py-3">
      <Label htmlFor="server" className="text-[13px] font-medium">Server URL</Label>
      <p className="text-muted-foreground mt-0.5 mb-2 text-xs">
        {loggedOut ? 'Your Vaultwarden address, for example https://vault.example.com.' : 'Log out to change the server. Your session is tied to the one you signed in to.'}
      </p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate(url.trim()); }}>
        <Input id="server" value={url} disabled={!loggedOut} inputMode="url" spellCheck={false} autoComplete="off" aria-invalid={!!error}
          onChange={(e) => { setUrl(e.target.value); setError(''); }} className="font-mono text-[13px]" />
        <Button type="submit" size="sm" disabled={!loggedOut || !dirty || save.isPending}>{save.isPending ? <Loader2 className="animate-spin" /> : <Check />}Save</Button>
      </form>
      {error && <p role="alert" className="text-destructive mt-2 text-xs">{error}</p>}
    </div>
  );
}

function Shortcuts() {
  const q = useQuery({ queryKey: ['commands'], queryFn: () => chrome.commands.getAll() });
  return (
    <>
      {q.data?.map((c) => (
        <div key={c.name} className="flex items-center justify-between gap-6 px-4 py-2.5">
          <span className="text-[13px]">{c.name === '_execute_action' ? 'Open Vaulty' : c.description || c.name}</span>
          {c.shortcut
            ? <kbd className="bg-muted border-border rounded-md border px-1.5 py-0.5 font-mono text-xs">{c.shortcut}</kbd>
            : <span className="text-muted-foreground text-xs">Not set</span>}
        </div>
      ))}
      <div className="px-4 py-3">
        <Button variant="outline" size="sm" onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}><Keyboard />Change in Chrome</Button>
      </div>
    </>
  );
}

function Body() {
  const qc = useQueryClient();
  const settings = useQuery(settingsQ);
  const status = useQuery(statusQ);
  useTheme(settings.data?.theme ?? 'system');
  useEffect(() => startLiveSync(), []);
  const patch = useMutation({
    mutationFn: (p: Partial<Settings>) => send<Settings>({ t: 'setSettings', patch: p }),
    onSuccess: (s) => qc.setQueryData(['settings'], s),
    onError: (e: Error) => toast(e.message),
  });
  const logout = useMutation({ mutationFn: () => send({ t: 'logout' }), onSuccess: () => qc.invalidateQueries() });
  const s = settings.data;
  if (!s || !status.data) return <div className="grid h-screen place-items-center"><Loader2 className="text-muted-foreground animate-spin" /></div>;
  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => patch.mutate({ [k]: v });
  const acct = status.data.account;

  return (
    <main className="animate-in-fast mx-auto flex max-w-[640px] flex-col gap-6 px-6 py-10">
      <header className="flex items-center gap-3">
        <Brand size={36} />
        <div>
          <h1 className="text-lg leading-tight font-semibold tracking-tight">Vaulty settings</h1>
          <p className="text-muted-foreground text-xs">{acct ? `${acct.email} · ${new URL(acct.serverUrl).host}` : 'Not logged in'}</p>
        </div>
      </header>

      <Card icon={Server} title="Server"><ServerUrl s={s} loggedOut={status.data.status === 'loggedOut'} /></Card>

      <Card icon={Lock} title="Security">
        <Row title="Lock after" hint="The vault locks and the key is dropped from memory."><Segmented label="Lock timeout" value={s.lockTimeoutMin} options={TIMEOUTS} onChange={set('lockTimeoutMin')} /></Row>
        <Row id="idle" title="Lock when the computer is idle" hint="Also locks when the screen locks."><Switch id="idle" aria-label="Lock when the computer is idle" checked={s.lockOnIdle} onCheckedChange={set('lockOnIdle')} /></Row>
        <Row title="Clear clipboard after" hint="Applies to passwords and codes copied from Vaulty."><Segmented label="Clipboard clear" value={s.clipboardClearSec} options={CLIPBOARD} onChange={set('clipboardClearSec')} /></Row>
        {status.data.status !== 'loggedOut' && (
          <div className="flex items-center justify-between gap-6 px-4 py-3">
            <span className="text-[13px]">Log out and remove the local encrypted cache</span>
            <Button variant="outline" size="sm" disabled={logout.isPending} onClick={() => logout.mutate()}>Log out</Button>
          </div>
        )}
      </Card>

      <Card icon={Fingerprint} title="Page integration">
        <Row id="menu" title="Inline autofill menu" hint="Shows matching logins on login fields."><Switch id="menu" aria-label="Inline autofill menu" checked={s.autofillMenu} onCheckedChange={set('autofillMenu')} /></Row>
        <Row id="save" title="Offer to save and update logins" hint="Asks after you submit a login form."><Switch id="save" aria-label="Offer to save and update logins" checked={s.savePrompt} onCheckedChange={set('savePrompt')} /></Row>
        <Row id="pk" title="Passkeys" hint="Create and use passkeys stored in your vault."><Switch id="pk" aria-label="Passkeys" checked={s.passkeys} onCheckedChange={set('passkeys')} /></Row>
      </Card>

      <Card icon={Palette} title="Appearance">
        <Row title="Theme"><Segmented label="Theme" value={s.theme} options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} onChange={set('theme')} /></Row>
        <Row title="Toolbar button opens"><Segmented label="Toolbar surface" value={s.surface} options={[{ value: 'popup', label: 'Popup' }, { value: 'sidepanel', label: 'Side panel' }]} onChange={set('surface')} /></Row>
      </Card>

      <Card icon={Keyboard} title="Shortcuts"><Shortcuts /></Card>
    </main>
  );
}

export function Options() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider><Body /><Toaster /></TooltipProvider>
    </QueryClientProvider>
  );
}
