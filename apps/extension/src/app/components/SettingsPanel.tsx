import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Loader2, LogOut, Server } from 'lucide-react';
import { send } from '@/lib/messages';
import type { Settings } from '@/lib/storage';
import { Button } from '@vaulty/ui/primitives/button';
import { Input } from '@vaulty/ui/primitives/input';
import { Switch } from '@vaulty/ui/primitives/switch';
import { listQ, statusQ } from '../lib/queries';
import { useSettings } from '../lib/use-settings';
import { toast } from './toast';

const TIMEOUTS: [number, string][] = [[1, '1 min'], [5, '5 min'], [15, '15 min'], [60, '1 hour'], [-1, 'Never']];
const CLIPBOARD: [number, string][] = [[10, '10 sec'], [30, '30 sec'], [60, '1 min'], [0, 'Never']];

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-1.5 px-1 text-[11.5px] font-semibold text-muted-foreground">{title}</h2>
      <div className="divide-y divide-border/60 rounded-xl border border-border bg-card">{children}</div>
    </section>
  );
}

function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[52px] items-center justify-between gap-3 px-3.5 py-2">
      <div className="min-w-0">
        <div className="text-[13px] font-medium">{title}</div>
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

function Select({ label, value, options, onChange }: { label: string; value: number; options: [number, string][]; onChange: (v: number) => void }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))}
      className="h-8 w-24 shrink-0 rounded-sm border border-input bg-card px-2 text-[12.5px]">
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="px-3.5 py-2.5">
      <div className="mb-1.5 text-[13px] font-medium">{label}</div>
      <div role="radiogroup" aria-label={label} className="flex rounded-lg bg-secondary p-[3px]">
        {options.map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)}
            className="h-[30px] flex-1 rounded-sm text-[12.5px] font-semibold text-muted-foreground aria-checked:bg-card aria-checked:text-foreground aria-checked:shadow-sm">{l}</button>
        ))}
      </div>
    </div>
  );
}

function Link({ title, value, onClick }: { title: string; value?: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex h-11 w-full items-center justify-between gap-3 px-3.5 text-left text-[13px] font-medium hover:bg-accent">
      {title}
      <span className="flex items-center gap-2 font-mono text-xs text-muted-foreground">{value}<ChevronRight className="size-3.5" /></span>
    </button>
  );
}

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
  return (
    <form className="px-3.5 py-3" onSubmit={(e) => { e.preventDefault(); save.mutate(url.trim()); }}>
      <label htmlFor="server" className="text-[13px] font-medium">Server URL</label>
      <p className="mb-2 text-xs text-muted-foreground">{loggedOut ? 'Your Vaultwarden address.' : 'Log out to change the server.'}</p>
      <div className="flex items-center gap-2">
        <Input id="server" value={url} disabled={!loggedOut} inputMode="url" spellCheck={false} autoComplete="off" aria-invalid={!!error}
          onChange={(e) => { setUrl(e.target.value); setError(''); }} className="font-mono" />
        <Button type="submit" disabled={!loggedOut || url.trim() === s.serverUrl || save.isPending}>{save.isPending && <Loader2 className="animate-spin" />}Save</Button>
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-destructive-text">{error}</p>}
    </form>
  );
}

/** One settings screen for the popup, the side panel and the options page. */
export function SettingsPanel({ onTrash, extra }: { onTrash?: () => void; extra?: ReactNode }) {
  const qc = useQueryClient();
  const { settings: s, patch } = useSettings();
  const status = useQuery(statusQ);
  const unlocked = status.data?.status === 'unlocked';
  const list = useQuery({ ...listQ, enabled: unlocked });
  const commands = useQuery({ queryKey: ['commands'], queryFn: () => chrome.commands.getAll() });
  const [busy, setBusy] = useState(false);
  const repair = useQuery({ queryKey: ['uriRepair'], queryFn: () => send<number>({ t: 'uriRepairCount' }), enabled: unlocked });
  const [fixing, setFixing] = useState(false);
  async function fix() {
    if (fixing) return;
    setFixing(true);
    try {
      const r = await send<{ repaired: number; failed: number }>({ t: 'repairUris' });
      toast(r.failed ? `Repaired ${r.repaired}, ${r.failed} failed` : `Repaired ${r.repaired} item${r.repaired === 1 ? '' : 's'}`);
    } catch (e) { toast(e instanceof Error ? e.message : 'Repair failed'); }
    finally { setFixing(false); await qc.invalidateQueries(); }
  }
  if (!s || !status.data) return <div className="grid place-items-center p-10"><Loader2 className="animate-spin text-muted-foreground" /></div>;
  const acct = status.data.account;
  const loggedOut = status.data.status === 'loggedOut';

  async function sync() {
    setBusy(true);
    try { await send({ t: 'sync' }); await qc.invalidateQueries(); toast('Vault synced'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Sync failed'); }
    finally { setBusy(false); }
  }

  return (
    <div className="flex flex-col gap-4">
      {acct && (
        <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand font-display text-base font-bold text-brand-foreground">{acct.email[0]?.toUpperCase()}</span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13.5px] font-semibold">{acct.email}</div>
            <div className="flex items-center gap-1 truncate text-xs text-muted-foreground"><Server className="size-3" />{new URL(acct.serverUrl).host}</div>
          </div>
        </div>
      )}
      {loggedOut && <Group title="Server"><ServerUrl s={s} loggedOut /></Group>}

      <Group title="Security">
        <Row title="Lock after" hint="Without activity"><Select label="Lock timeout" value={s.lockTimeoutMin} options={TIMEOUTS} onChange={(v) => void patch({ lockTimeoutMin: v })} /></Row>
        <Row title="Lock when you step away" hint="5 minutes idle, or when the screen locks"><Switch aria-label="Lock when the computer is idle" checked={s.lockOnIdle} onCheckedChange={(v) => void patch({ lockOnIdle: v })} /></Row>
        <Row title="Clear clipboard" hint="After copying a secret"><Select label="Clipboard clear" value={s.clipboardClearSec} options={CLIPBOARD} onChange={(v) => void patch({ clipboardClearSec: v })} /></Row>
        <Row title="Breach check" hint="Sends hash prefixes to haveibeenpwned.com"><Switch aria-label="Breach check" checked={s.breachCheck} onCheckedChange={(v) => void patch({ breachCheck: v })} /></Row>
        {extra}
      </Group>

      <Group title="Autofill">
        <Row title="Inline menu in fields" hint="Shows matches on login fields"><Switch aria-label="Inline autofill menu" checked={s.autofillMenu} onCheckedChange={(v) => void patch({ autofillMenu: v })} /></Row>
        <Row title="Offer to save logins"><Switch aria-label="Offer to save and update logins" checked={s.savePrompt} onCheckedChange={(v) => void patch({ savePrompt: v })} /></Row>
        <Row title="Use Vaulty for passkeys" hint="Replaces the browser's passkey prompt"><Switch aria-label="Passkeys" checked={s.passkeys} onCheckedChange={(v) => void patch({ passkeys: v })} /></Row>
      </Group>

      <Group title="Appearance">
        <Segmented label="Theme" value={s.theme} options={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]} onChange={(v) => void patch({ theme: v })} />
        <Segmented label="Toolbar button opens" value={s.surface} options={[['popup', 'Popup'], ['sidepanel', 'Side panel']]} onChange={(v) => void patch({ surface: v })} />
        <Segmented label="Popup layout" value={s.twoPane ? 'two' : 'one'} options={[['one', 'One pane'], ['two', 'Two panes']]} onChange={(v) => void patch({ twoPane: v === 'two' })} />
      </Group>

      <Group title="Keyboard shortcuts">
        {commands.data?.map((c) => (
          <Row key={c.name} title={c.name === '_execute_action' ? 'Open Vaulty' : c.description || c.name ||''}>
            {c.shortcut ? <kbd className="rounded-xs border border-border bg-secondary px-1.5 py-0.5 font-mono text-[11px]">{c.shortcut}</kbd> : <span className="text-xs text-muted-foreground">Not set</span>}
          </Row>
        ))}
        <Link title="Change in Chrome" onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })} />
      </Group>

      {unlocked && (
        <Group title="Vault">
          {!!repair.data && <Link title={fixing ? 'Repairing…' : 'Repair websites for other Bitwarden apps'} value={repair.data} onClick={() => void fix()} />}
          <Link title={busy ? 'Syncing…' : 'Sync now'} onClick={() => void sync()} />
          {onTrash && <Link title="Trash" value={list.data?.items.filter((i) => i.deleted).length} onClick={onTrash} />}
          <Link title="Open in side panel" onClick={async () => { const w = await chrome.windows.getCurrent(); await chrome.sidePanel.open({ windowId: w.id! }); window.close(); }} />
        </Group>
      )}

      <footer className="flex items-center justify-between px-1">
        <span className="font-mono text-[11px] text-muted-foreground">Vaulty {chrome.runtime.getManifest().version}</span>
        {!loggedOut && (
          <Button variant="destructive-ghost" size="sm" onClick={async () => { await send({ t: 'logout' }); await qc.invalidateQueries(); }}><LogOut />Log out</Button>
        )}
      </footer>
    </div>
  );
}

