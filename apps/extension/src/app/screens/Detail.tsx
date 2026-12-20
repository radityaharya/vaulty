import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ArrowLeft, Download, File as FileIcon, Fingerprint, Loader2, MoreHorizontal, Paperclip, Pencil, RotateCcw, Star, Trash2, X } from 'lucide-react';
import { send } from '@/lib/messages';
import { Button } from '@vaulty/ui/primitives/button';
import { Skeleton } from '@vaulty/ui/primitives/skeleton';
import { Badge } from '@vaulty/ui/primitives/badge';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@vaulty/ui/primitives/dropdown-menu';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@vaulty/ui/primitives/dialog';
import { toast } from '../components/toast';
import { TotpField } from '../components/TotpField';
import { CipherType, type CipherView } from '@vaulty/core/vault/types';
import { cipherQ, listQ } from '../lib/queries';
import { typeLabel } from '../lib/format';
import { ItemIcon } from '../components/ItemIcon';
import { Field } from '../components/Field';

function Section({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="border-border bg-card rounded-xl border py-1">
      {title && <h3 className="text-muted-foreground px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wide uppercase">{title}</h3>}
      {children}
    </section>
  );
}

const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

function bytesToB64(buf: ArrayBuffer): string {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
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
    <Section title="Attachments">
      {c.attachments.map((a) => (
        <div key={a.id} data-testid="attachment-row" className="flex items-center gap-3 px-3 py-2">
          <span className="bg-muted text-muted-foreground grid size-8 shrink-0 place-items-center rounded-lg"><FileIcon size={15} /></span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium">{a.fileName}</p>
            <p className="text-muted-foreground text-xs">{a.size > 0 ? fmtSize(a.size) : a.sizeName}</p>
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
        <div className="px-3 py-2">
          <input ref={input} type="file" hidden data-testid="attachment-input" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
          <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => input.current?.click()}>
            {busy === 'upload' ? <Loader2 className="animate-spin" /> : <Paperclip />}Attach file
          </Button>
        </div>
      )}
    </Section>
  );
}

function Body({ c }: { c: CipherView }) {
  const l = c.login;
  const id = c.identity;
  const fullName = id ? [id.title, id.firstName, id.middleName, id.lastName].filter(Boolean).join(' ') : '';
  const address = id ? [id.address1, id.address2, id.address3, [id.postalCode, id.city].filter(Boolean).join(' '), id.state, id.country].filter(Boolean).join('\n') : '';
  return (
    <div className="flex flex-col gap-3 px-4 pt-2 pb-4">
      {c.type === CipherType.Login && l && (
        <Section>
          <Field label="Username" value={l.username} />
          <Field label="Password" value={l.password} secret mono />
          {l.totp && <TotpField id={c.id} />}
          {l.uris.map((u, i) => <Field key={i} label={i === 0 ? 'Website' : `Website ${i + 1}`} value={u.uri} href={/^https?:\/\//.test(u.uri)} />)}
        </Section>
      )}
      {c.type === CipherType.Card && c.card && (
        <Section>
          <Field label="Cardholder" value={c.card.cardholderName} />
          <Field label="Brand" value={c.card.brand} />
          <Field label="Number" value={c.card.number} secret mono />
          <Field label="Expires" value={[c.card.expMonth, c.card.expYear].filter(Boolean).join(' / ')} />
          <Field label="Security code" value={c.card.code} secret mono />
        </Section>
      )}
      {c.type === CipherType.Identity && id && (
        <Section>
          <Field label="Name" value={fullName} />
          <Field label="Email" value={id.email} />
          <Field label="Phone" value={id.phone} />
          <Field label="Company" value={id.company} />
          <Field label="Address" value={address} multiline />
          <Field label="Username" value={id.username} />
          <Field label="SSN" value={id.ssn} secret mono />
          <Field label="Passport" value={id.passportNumber} secret mono />
          <Field label="License" value={id.licenseNumber} secret mono />
        </Section>
      )}
      {c.type === CipherType.SshKey && c.sshKey && (
        <Section>
          <Field label="Public key" value={c.sshKey.publicKey} mono multiline />
          <Field label="Fingerprint" value={c.sshKey.keyFingerprint} mono />
          <Field label="Private key" value={c.sshKey.privateKey} secret mono multiline />
        </Section>
      )}
      {c.type === CipherType.Login && l && l.fido2Credentials.length > 0 && (
        <Section title="Passkeys">
          {l.fido2Credentials.map((f) => (
            <div key={f.credentialId} data-testid="passkey-row" className="flex items-center gap-3 px-3 py-2">
              <span className="bg-muted text-muted-foreground grid size-8 shrink-0 place-items-center rounded-lg"><Fingerprint size={15} /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">{f.userDisplayName || f.userName || 'Passkey'}</p>
                <p className="text-muted-foreground truncate text-xs">{f.rpName || f.rpId} · {f.rpId}</p>
              </div>
              {f.creationDate && <span className="text-muted-foreground shrink-0 text-[11px]">{new Date(f.creationDate).toLocaleDateString(undefined, { dateStyle: 'medium' })}</span>}
            </div>
          ))}
        </Section>
      )}
      <Attachments c={c} />
      {c.fields.length > 0 && (
        <Section title="Custom fields">
          {c.fields.map((f, i) => <Field key={i} label={f.name || 'Field'} value={f.value} secret={f.type === 1} />)}
        </Section>
      )}
      {c.passwordHistory.length > 0 && (
        <Section title="Password history">
          {c.passwordHistory.map((h, i) => (
            <Field key={i} label={new Date(h.lastUsedDate).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} value={h.password} secret mono />
          ))}
        </Section>
      )}
      {c.notes && <Section title="Notes"><Field label="" value={c.notes} multiline /></Section>}
      <p className="text-muted-foreground px-1 text-[11px]">Updated {new Date(c.revisionDate).toLocaleDateString(undefined, { dateStyle: 'medium' })}</p>
    </div>
  );
}

function Actions({ c }: { c: CipherView }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const trashed = !!c.deletedDate;

  async function run(fn: () => Promise<unknown>, msg: string, after?: () => void) {
    setBusy(true);
    try { await fn(); await qc.invalidateQueries(); toast(msg); after?.(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Something went wrong'); }
    finally { setBusy(false); setConfirm(false); }
  }
  const toList = () => void nav({ to: '/', replace: true });

  return (
    <div className="flex items-center gap-0.5">
      {!trashed && (
        <Button variant="ghost" size="icon" aria-label={c.favorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={c.favorite} disabled={busy}
          onClick={() => void run(() => send({ t: 'setFavorite', id: c.id, favorite: !c.favorite }), c.favorite ? 'Removed from favorites' : 'Added to favorites')}>
          <Star className={c.favorite ? 'fill-warning text-warning' : ''} />
        </Button>
      )}
      {trashed ? (
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(() => send({ t: 'restoreCipher', id: c.id }), 'Item restored')}><RotateCcw />Restore</Button>
      ) : (
        <Button variant="outline" size="sm" onClick={() => void nav({ to: '/edit/$id', params: { id: c.id } })}><Pencil />Edit</Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="More actions" />}><MoreHorizontal /></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {!trashed && <DropdownMenuItem onClick={() => void run(() => send({ t: 'deleteCipher', id: c.id, permanent: false }), 'Moved to trash', toList)}><Trash2 />Move to trash</DropdownMenuItem>}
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
    </div>
  );
}

export function DetailPane({ id, onBack }: { id: string; onBack?: () => void }) {
  const q = useQuery(cipherQ(id));
  const list = useQuery(listQ);
  const folder = list.data?.folders.find((f) => f.id === q.data?.folderId)?.name;
  return (
    <div className="flex h-full flex-col">
      <header className="flex shrink-0 items-center gap-3 px-4 pt-4 pb-2">
        {onBack && <Button variant="ghost" size="icon" aria-label="Back" className="-ml-2" onClick={onBack}><ArrowLeft /></Button>}
        {q.data ? (
          <>
            <ItemIcon type={q.data.type} name={q.data.name} size={44} />
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-base leading-tight font-semibold tracking-tight">{q.data.name}</h2>
              <div className="text-muted-foreground mt-0.5 flex items-center gap-1.5 text-xs">
                {typeLabel(q.data.type)}{folder && <> · {folder}</>}{q.data.deletedDate && <Badge variant="destructive">In trash</Badge>}
              </div>
            </div>
            <Actions c={q.data} />
          </>
        ) : <><Skeleton className="size-11 rounded-lg" /><div className="space-y-2"><Skeleton className="h-4 w-36" /><Skeleton className="h-3 w-20" /></div></>}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {q.isPending && <div className="flex flex-col gap-2 p-4"><Skeleton className="h-40 rounded-xl" /></div>}
        {q.isError && <p role="alert" className="text-destructive p-4 text-sm">{q.error.message}</p>}
        {q.data && <Body c={q.data} />}
      </div>
    </div>
  );
}
