import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ArrowRight, ChevronLeft, Download, ExternalLink, File as FileIcon, KeyRound, Loader2, MoreHorizontal, Paperclip, Pencil, RotateCcw, Star, Trash2, X } from 'lucide-react';
import { hostsOf } from '@/lib/hosts';
import { send } from '@/lib/messages';
import { Button } from '@vaulty/ui/primitives/button';
import { Badge } from '@vaulty/ui/primitives/badge';
import { Skeleton } from '@vaulty/ui/primitives/skeleton';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@vaulty/ui/primitives/dropdown-menu';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@vaulty/ui/primitives/dialog';
import { CipherType, type CipherView } from '@vaulty/core/vault/types';
import { cipherQ, listQ, siteQ, usageQ } from '../lib/queries';
import { overlayOpen } from '../lib/overlay';
import { useTwoPane } from '../lib/use-two-pane';
import { typeLabel } from '../lib/format';
import { useCopy } from '../lib/use-settings';
import { meterValue } from '../lib/health';
import { copyKey, fillOnSite, useItemActions } from '../lib/actions';
import { toast, toastUndo } from '../components/toast';
import { TotpField } from '../components/TotpField';
import { PasswordGate } from '../components/PasswordGate';
import { ItemIcon } from '../components/ItemIcon';
import { FieldGroup, FieldRow } from '../components/vaulty/field-group';
import { StrengthMeter } from '../components/vaulty/strength-meter';

const fmtDate = (d: string) => new Date(d).toLocaleDateString(undefined, { dateStyle: 'medium' });
const day = (d: string | number) => {
  const n = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : fmtDate(new Date(d).toISOString());
};
const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

function bytesToB64(buf: ArrayBuffer): string {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

function Value({ label, value, secret, mono, multiline }: { label: string; value: string; secret?: boolean; mono?: boolean; multiline?: boolean }) {
  const copy = useCopy();
  if (!value) return null;
  return <FieldRow label={label} value={value} secret={secret ? value : undefined} mono={mono} multiline={multiline} onCopy={() => copy(value, label || 'Note')} />;
}

function Group({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section>
      {title && <h3 className="mb-1.5 px-1 text-xs font-semibold text-muted-foreground">{title}</h3>}
      <FieldGroup>{children}</FieldGroup>
    </section>
  );
}

function Website({ uri, label }: { uri: string; label: string }) {
  const copy = useCopy();
  const web = /^https?:\/\//.test(uri);
  return (
    <FieldRow label={label} onCopy={web ? undefined : () => copy(uri, label)}
      value={web ? <a className="text-brand-text underline underline-offset-2" href={uri} target="_blank" rel="noreferrer noopener">{uri.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a> : uri}
      trailing={web && <a href={uri} target="_blank" rel="noreferrer noopener" aria-label={`Open ${label}`} className="inline-flex size-8 shrink-0 items-center justify-center rounded-sm hover:bg-accent"><ExternalLink className="size-3.5" /></a>} />
  );
}

function Password({ c }: { c: CipherView }) {
  const copy = useCopy();
  const value = c.login!.password;
  const strength = useQuery({ queryKey: ['strength', c.id, c.revisionDate], queryFn: () => send<number>({ t: 'strength', id: c.id }), enabled: !!value });
  if (!value) return null;
  return <FieldRow label="Password" secret={value} aside={strength.data !== undefined && <StrengthMeter value={meterValue(strength.data)} />} onCopy={() => copy(value, 'Password')} />;
}

function Attachments({ c }: { c: CipherView }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const trashed = !!c.deletedDate;

  async function run(key: string, fn: () => Promise<void>, ok?: string) {
    setBusy(key);
    try { await fn(); await qc.invalidateQueries(); if (ok) toast(ok); }
    catch (e) { toast(e instanceof Error ? e.message : 'Something went wrong'); }
    finally { setBusy(null); }
  }
  async function upload(file: File) {
    if (file.size > 25 * 1024 * 1024) { toast('Attachments are limited to 25 MB'); return; }
    await run('upload', async () => {
      await send({ t: 'addAttachment', id: c.id, fileName: file.name, data: bytesToB64(await file.arrayBuffer()) });
    }, 'File attached');
  }
  async function download(id: string) {
    await run(id, async () => {
      const r = await send<{ name: string; data: string }>({ t: 'getAttachment', id: c.id, attachmentId: id });
      const bin = atob(r.data);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes]));
      const a = Object.assign(document.createElement('a'), { href: url, download: r.name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    });
  }

  if (!c.attachments.length && (trashed || !c.edit)) return null;
  return (
    <Group title="Attachments">
      {c.attachments.map((a) => (
        <div key={a.id} data-testid="attachment-row" className="flex items-center gap-3 py-[9px] pl-3.5 pr-2">
          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-secondary"><FileIcon className="size-3.5" /></span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{a.fileName}</p>
            <p className="text-xs text-muted-foreground">{a.size > 0 ? fmtSize(a.size) : a.sizeName}</p>
          </div>
          <Button variant="ghost" size="icon" aria-label={`Download ${a.fileName}`} disabled={busy !== null} onClick={() => void download(a.id)}>
            {busy === a.id ? <Loader2 className="animate-spin" /> : <Download />}
          </Button>
          {!trashed && c.edit && (
            <Button variant="ghost" size="icon" aria-label={`Remove ${a.fileName}`} disabled={busy !== null}
              onClick={() => void run(`rm${a.id}`, async () => { await send({ t: 'deleteAttachment', id: c.id, attachmentId: a.id }); }, 'Attachment removed')}>
              <X />
            </Button>
          )}
        </div>
      ))}
      {!trashed && c.edit && (
        <div className="px-3.5 py-2">
          <input ref={input} type="file" hidden data-testid="attachment-input" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
          <Button variant="ghost" size="sm" className="-ml-2" disabled={busy !== null} onClick={() => input.current?.click()}>
            {busy === 'upload' ? <Loader2 className="animate-spin" /> : <Paperclip />}Attach file
          </Button>
        </div>
      )}
    </Group>
  );
}

function Body({ c }: { c: CipherView }) {
  const [history, setHistory] = useState(false);
  const site = useQuery(siteQ);
  const two = useTwoPane(); // the list beside it already has the Fill button
  const used = useQuery({ ...usageQ, staleTime: 0 }).data?.[c.id];
  const l = c.login;
  const id = c.identity;
  const fullName = id ? [id.title, id.firstName, id.middleName, id.lastName].filter(Boolean).join(' ') : '';
  const address = id ? [id.address1, id.address2, id.address3, [id.postalCode, id.city].filter(Boolean).join(' '), id.state, id.country].filter(Boolean).join('\n') : '';
  return (
    <div className="flex flex-col gap-2.5 px-4 pb-4">
      {!two && !c.deletedDate && site.data?.ids.includes(c.id) && (
        <button type="button" onClick={() => void fillOnSite(c.id)} className="flex h-11 shrink-0 items-center justify-between rounded-lg bg-brand pl-4 pr-1.5 text-base font-semibold text-brand-foreground">
          Fill on {site.data.host}
          <span className="grid size-8 place-items-center rounded-sm bg-brand-foreground text-brand"><ArrowRight className="size-3.5" /></span>
        </button>
      )}
      {c.type === CipherType.Login && l && (l.username || l.password || l.totp || l.fido2Credentials.length > 0 || l.uris.length > 0) && (
        <Group>
          <Value label="Username" value={l.username} />
          <Password c={c} />
          {l.totp && <TotpField id={c.id} />}
          {l.fido2Credentials.map((f) => (
            <div key={f.credentialId} data-testid="passkey-row">
              <FieldRow label="Passkey" leading={<span className="grid size-8 place-items-center rounded-md bg-brand text-brand-foreground"><KeyRound className="size-3.5" /></span>}
                value={`${f.userDisplayName || f.userName || f.rpId} · ${f.rpId}${f.creationDate ? ` · ${fmtDate(f.creationDate)}` : ''}`} />
            </div>
          ))}
          {l.uris.map((u, i) => <Website key={i} label={i === 0 ? 'Website' : `Website ${i + 1}`} uri={u.uri} />)}
        </Group>
      )}
      {c.type === CipherType.Card && c.card && (
        <Group>
          <Value label="Cardholder" value={c.card.cardholderName} />
          <Value label="Brand" value={c.card.brand} />
          <Value label="Number" value={c.card.number} secret />
          <Value label="Expires" value={[c.card.expMonth, c.card.expYear].filter(Boolean).join(' / ')} />
          <Value label="Security code" value={c.card.code} secret />
        </Group>
      )}
      {c.type === CipherType.Identity && id && (
        <Group>
          <Value label="Name" value={fullName} />
          <Value label="Email" value={id.email} />
          <Value label="Phone" value={id.phone} />
          <Value label="Company" value={id.company} />
          <Value label="Address" value={address} multiline />
          <Value label="Username" value={id.username} />
          <Value label="SSN" value={id.ssn} secret />
          <Value label="Passport" value={id.passportNumber} secret />
          <Value label="License" value={id.licenseNumber} secret />
        </Group>
      )}
      {c.type === CipherType.SshKey && c.sshKey && (
        <Group>
          <Value label="Public key" value={c.sshKey.publicKey} mono multiline />
          <Value label="Fingerprint" value={c.sshKey.keyFingerprint} mono />
          <Value label="Private key" value={c.sshKey.privateKey} secret multiline />
        </Group>
      )}
      {c.fields.length > 0 && (
        <Group title="Custom fields">
          {c.fields.map((f, i) => f.type === 2
            ? <FieldRow key={i} label={f.name || 'Field'} value={f.value === 'true' ? 'Yes' : 'No'} />
            : f.type === 3 ? <FieldRow key={i} label={f.name || 'Field'} value="Linked to another field" />
            : <Value key={i} label={f.name || 'Field'} value={f.value} secret={f.type === 1} />)}
        </Group>
      )}
      {c.notes && <Group title="Notes"><Value label="" value={c.notes} multiline /></Group>}
      <Attachments c={c} />
      <div className="flex items-start justify-between gap-3 px-1 text-xs text-muted-foreground">
        <span>Edited {day(c.revisionDate)}{c.creationDate && ` · Created ${day(c.creationDate)}`}{used && ` · Last used ${day(used)}`}</span>
        {c.passwordHistory.length > 0 && (
          <button type="button" aria-expanded={history} className="shrink-0 font-semibold text-foreground" onClick={() => setHistory(!history)}>Password history ({c.passwordHistory.length})</button>
        )}
      </div>
      {history && (
        <Group>
          {c.passwordHistory.map((h, i) => <Value key={i} label={new Date(h.lastUsedDate).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} value={h.password} secret />)}
        </Group>
      )}
    </div>
  );
}

function Actions({ c }: { c: CipherView }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (!e.defaultPrevented && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !overlayOpen()) { e.preventDefault(); setMenu(true); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [busy, setBusy] = useState(false);
  const trashed = !!c.deletedDate;

  async function run(fn: () => Promise<unknown>, msg: string | null, after?: () => void) {
    setBusy(true);
    try { await fn(); await qc.invalidateQueries(); if (msg) toast(msg); after?.(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Something went wrong'); }
    finally { setBusy(false); setConfirm(false); }
  }
  const toList = () => void nav({ to: '/', replace: true });

  return (
    <>
      {!trashed && (
        <Button variant="ghost" size="icon" aria-label={c.favorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={c.favorite} disabled={busy}
          onClick={() => void run(() => send({ t: 'setFavorite', id: c.id, favorite: !c.favorite }), c.favorite ? 'Removed from favorites' : 'Added to favorites')}>
          <Star className={c.favorite ? 'fill-star text-star' : ''} />
        </Button>
      )}
      {trashed ? (
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(() => send({ t: 'restoreCipher', id: c.id }), 'Item restored')}><RotateCcw />Restore</Button>
      ) : (
        <Button variant="outline" size="sm" onClick={() => void nav({ to: '/edit/$id', params: { id: c.id } })}><Pencil />Edit</Button>
      )}
      <DropdownMenu open={menu} onOpenChange={setMenu}>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="More actions" />}><MoreHorizontal /></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {!trashed && <DropdownMenuItem onClick={() => void run(() => send({ t: 'deleteCipher', id: c.id, permanent: false }), null, () => {
            toList();
            toastUndo('Moved to trash', async () => { await send({ t: 'restoreCipher', id: c.id }); await qc.invalidateQueries(); });
          })}><Trash2 />Move to trash</DropdownMenuItem>}
          {trashed && <DropdownMenuItem variant="destructive" onClick={() => setConfirm(true)}><Trash2 />Delete permanently</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete permanently?</DialogTitle>
            <DialogDescription>“{c.name}” will be removed for good. This can’t be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
            <Button variant="destructive" disabled={busy} onClick={() => void run(() => send({ t: 'deleteCipher', id: c.id, permanent: true }), 'Item deleted', toList)}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DetailPane({ id, onBack, onLeave }: { id: string; onBack?: () => void; onLeave?: () => void }) {
  const q = useQuery(cipherQ(id));
  const list = useQuery(listQ);
  const c = q.data;
  const pane = useRef<HTMLDivElement>(null);
  const act = useItemActions();
  const item = list.data?.items.find((i) => i.id === id);
  // Focus follows the item, so the keys below and the screen reader start here.
  useEffect(() => { if (onBack) pane.current?.focus({ preventScroll: true }); }, [onBack === undefined]);
  function onKey(e: React.KeyboardEvent) {
    if (e.defaultPrevented || overlayOpen()) return;
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    const leave = onBack ?? onLeave;
    if (leave && (e.key === 'Escape' || (e.key === 'ArrowLeft' && !typing))) { e.preventDefault(); leave(); return; }
    const what = item && !typing && !getSelection()?.toString() ? copyKey(e, item) : null;
    if (what) { e.preventDefault(); act(what, item!); }
  }
  const folder = list.data?.folders.find((f) => f.id === c?.folderId)?.name;
  const org = list.data?.orgs.find((o) => o.id === c?.organizationId)?.name;
  return (
    <div ref={pane} data-detail tabIndex={-1} onKeyDown={onKey} className="flex h-full flex-col outline-none">
      <header className="flex h-[52px] shrink-0 items-center gap-1 px-3">
        {onBack && <Button variant="ghost" size="icon" aria-label="Back" onClick={onBack}><ChevronLeft /></Button>}
        <span className="min-w-0 flex-1 truncate px-1 text-xs text-muted-foreground">{org ?? 'Personal'}{folder && ` / ${folder}`}</span>
        {c && <Actions c={c} />}
      </header>
      <div className="flex shrink-0 items-center gap-3.5 px-4 pb-3">
        {c ? (
          <>
            <ItemIcon type={c.type} name={c.name} hosts={hostsOf(c.login?.uris)} size="lg" emphasis />
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-display text-xl font-bold leading-tight">{c.name}</h2>
              <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                {typeLabel(c.type)}{c.deletedDate && <Badge variant="weak">In trash</Badge>}
              </div>
            </div>
          </>
        ) : <><Skeleton className="size-13 rounded-xl" /><div className="space-y-2"><Skeleton className="h-4 w-36" /><Skeleton className="h-3 w-20" /></div></>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {q.isPending && <div className="p-4"><Skeleton className="h-40 rounded-xl" /></div>}
        {q.isError && <p role="alert" className="p-4 text-destructive-text">{q.error.message}</p>}
        {c && (c.needsPassword ? <PasswordGate id={c.id} /> : <Body c={c} />)}
      </div>
    </div>
  );
}
