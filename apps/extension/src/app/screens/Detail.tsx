import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Star } from 'lucide-react';
import { Button } from '@vaulty/ui/primitives/button';
import { Skeleton } from '@vaulty/ui/primitives/skeleton';
import { Badge } from '@vaulty/ui/primitives/badge';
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
      {c.fields.length > 0 && (
        <Section title="Custom fields">
          {c.fields.map((f, i) => <Field key={i} label={f.name || 'Field'} value={f.value} secret={f.type === 1} />)}
        </Section>
      )}
      {c.notes && <Section title="Notes"><Field label="" value={c.notes} multiline /></Section>}
      <p className="text-muted-foreground px-1 text-[11px]">Updated {new Date(c.revisionDate).toLocaleDateString(undefined, { dateStyle: 'medium' })}</p>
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
              <div className="text-muted-foreground mt-0.5 text-xs">{typeLabel(q.data.type)}{folder && <> · {folder}</>}</div>
            </div>
            {q.data.favorite && <Star size={14} className="fill-warning text-warning" aria-label="Favorite" />}
            {q.data.deletedDate && <Badge variant="destructive">In trash</Badge>}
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
