import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useForm } from '@tanstack/react-form';
import { ArrowLeft, Dices, Loader2, Plus, X } from 'lucide-react';
import { send, type CipherInput } from '@/lib/messages';
import { CARD_KEYS, CipherType, IDENTITY_KEYS, type CipherView, type IdentityKey } from '@vaulty/core/vault/types';
import { Button } from '@vaulty/ui/primitives/button';
import { Input } from '@vaulty/ui/primitives/input';
import { Textarea } from '@vaulty/ui/primitives/textarea';
import { Switch } from '@vaulty/ui/primitives/switch';
import { Skeleton } from '@vaulty/ui/primitives/skeleton';
import { cn } from '@vaulty/ui/lib/utils';
import { cipherQ, listQ } from '../lib/queries';
import { typeLabel } from '../lib/format';
import { ItemIcon } from '../components/ItemIcon';
import { Generator } from '../components/Generator';
import { toast } from '../components/toast';

interface Values {
  name: string; notes: string; folderId: string; favorite: boolean; reprompt: boolean;
  username: string; password: string; totp: string; uris: string[];
  card: Record<(typeof CARD_KEYS)[number], string>;
  identity: Record<IdentityKey, string>;
  fields: { name: string; value: string; type: number }[];
}

const blank = <T extends string>(keys: readonly T[]) => Object.fromEntries(keys.map((k) => [k, ''])) as Record<T, string>;

function initial(type: number, c?: CipherView): Values {
  return {
    name: c?.name ?? '', notes: c?.notes ?? '', folderId: c?.folderId ?? '', favorite: c?.favorite ?? false, reprompt: (c?.reprompt ?? 0) === 1,
    username: c?.login?.username ?? '', password: c?.login?.password ?? '', totp: c?.login?.totp ?? '',
    uris: c?.login?.uris.length ? c.login.uris.map((u) => u.uri) : type === CipherType.Login ? [''] : [],
    card: { ...blank(CARD_KEYS), ...(c?.card ?? {}) },
    identity: { ...blank(IDENTITY_KEYS), ...(c?.identity ?? {}) },
    fields: c?.fields.map((f) => ({ name: f.name, value: f.value, type: f.type })) ?? [],
  };
}

const LABELS: Record<string, string> = {
  cardholderName: 'Cardholder name', brand: 'Brand', number: 'Number', expMonth: 'Expiry month', expYear: 'Expiry year', code: 'Security code',
  title: 'Title', firstName: 'First name', middleName: 'Middle name', lastName: 'Last name', address1: 'Address 1', address2: 'Address 2', address3: 'Address 3',
  city: 'City', state: 'State', postalCode: 'Postal code', country: 'Country', company: 'Company', email: 'Email', phone: 'Phone',
  ssn: 'SSN', username: 'Username', passportNumber: 'Passport number', licenseNumber: 'License number',
};

function Row({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={htmlFor} className="text-foreground/80 text-xs font-medium">{label}</label>
      {children}
    </div>
  );
}
function Section({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="border-border flex flex-col gap-3 border-t py-5 first:border-t-0 first:pt-2">
      {title && <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">{title}</h3>}
      {children}
    </section>
  );
}

function EditorForm({ type, existing, onDone, onCancel }: { type: number; existing?: CipherView; onDone: (id: string) => void; onCancel: () => void }) {
  const qc = useQueryClient();
  const { data: list } = useQuery(listQ);
  const [gen, setGen] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (gen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role=dialog], [role=menu]')) onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [gen, onCancel]);

  const form = useForm({
    defaultValues: initial(type, existing),
    onSubmit: async ({ value: v }) => {
      setError('');
      const input: CipherInput = {
        id: existing?.id ?? null, type, name: v.name.trim(), notes: v.notes,
        folderId: v.folderId || null, organizationId: existing?.organizationId ?? null, collectionIds: existing?.collectionIds ?? [],
        favorite: v.favorite, reprompt: v.reprompt ? 1 : 0,
        fields: v.fields.filter((f) => f.name.trim() || f.value),
        ...(type === CipherType.Login && { login: { username: v.username, password: v.password, totp: v.totp.trim(), uris: v.uris.filter((u) => u.trim()).map((uri) => ({ uri: uri.trim(), match: null })) } }),
        ...(type === CipherType.Card && { card: v.card }),
        ...(type === CipherType.Identity && { identity: v.identity }),
      };
      try {
        const id = await send<string>({ t: 'saveCipher', cipher: input });
        await qc.invalidateQueries();
        toast(existing ? 'Changes saved' : 'Item created');
        onDone(id);
      } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    },
  });

  return (
    <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void form.handleSubmit(); }}
      className="flex h-full flex-col">
      <header className="flex shrink-0 items-center gap-3 px-5 pt-4 pb-3">
        <Button type="button" variant="ghost" size="icon" aria-label="Cancel" className="-ml-2" onClick={onCancel}><ArrowLeft /></Button>
        <ItemIcon type={type} name={existing?.name ?? typeLabel(type)} size={36} />
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold tracking-tight">{existing ? 'Edit item' : `New ${typeLabel(type).toLowerCase()}`}</h2>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-lg flex-col px-5 pt-1 pb-6">
          <Section>
            <form.Field name="name" validators={{ onSubmit: ({ value }) => (value.trim() ? undefined : 'Name is required') }}>
              {(f) => (
                <Row label="Name" htmlFor="f-name">
                  <Input id="f-name" autoFocus value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} aria-invalid={f.state.meta.errors.length > 0} />
                  {f.state.meta.errors.length > 0 && <p role="alert" className="text-destructive text-xs">{String(f.state.meta.errors[0])}</p>}
                </Row>
              )}
            </form.Field>
            <form.Field name="folderId">
              {(f) => (
                <Row label="Folder" htmlFor="f-folder">
                  <select id="f-folder" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)}
                    className="border-input bg-transparent dark:bg-input/30 h-8 w-full rounded-lg border px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50">
                    <option value="">No folder</option>
                    {list?.folders.map((fo) => <option key={fo.id} value={fo.id}>{fo.name}</option>)}
                  </select>
                </Row>
              )}
            </form.Field>
          </Section>

          {type === CipherType.Login && (
            <Section title="Login">
              <form.Field name="username">{(f) => (
                <Row label="Username" htmlFor="f-user"><Input id="f-user" autoComplete="off" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} /></Row>
              )}</form.Field>
              <form.Field name="password">{(f) => (
                <Row label="Password" htmlFor="f-pass">
                  <div className="flex gap-1">
                    <Input id="f-pass" autoComplete="off" className="font-mono" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} />
                    <Button type="button" variant="outline" size="icon" aria-label="Generate password" aria-expanded={gen} onClick={() => setGen((g) => !g)}><Dices /></Button>
                  </div>
                  {gen && <Generator onUse={(v) => f.handleChange(v)} onClose={() => setGen(false)} />}
                </Row>
              )}</form.Field>
              <form.Field name="totp">{(f) => (
                <Row label="Authenticator key (TOTP)" htmlFor="f-totp">
                  <Input id="f-totp" autoComplete="off" spellCheck={false} placeholder="Base32 secret or otpauth:// URI" className="font-mono" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} />
                </Row>
              )}</form.Field>
              <form.Field name="uris" mode="array">{(f) => (
                <Row label="Websites">
                  <div className="flex flex-col gap-1.5">
                    {f.state.value.map((_, i) => (
                      <form.Field key={i} name={`uris[${i}]`}>{(uf) => (
                        <div className="flex gap-1">
                          <Input aria-label={`Website ${i + 1}`} placeholder="https://" value={uf.state.value} onChange={(e) => uf.handleChange(e.target.value)} />
                          <Button type="button" variant="ghost" size="icon" aria-label={`Remove website ${i + 1}`} onClick={() => f.removeValue(i)}><X /></Button>
                        </div>
                      )}</form.Field>
                    ))}
                    <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => f.pushValue('')}><Plus />Add website</Button>
                  </div>
                </Row>
              )}</form.Field>
            </Section>
          )}

          {type === CipherType.Card && (
            <Section title="Card details">
              {CARD_KEYS.map((k) => (
                <form.Field key={k} name={`card.${k}`}>{(f) => (
                  <Row label={LABELS[k]!} htmlFor={`f-${k}`}><Input id={`f-${k}`} autoComplete="off" className={cn(k === 'number' || k === 'code' ? 'font-mono' : '')} value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} /></Row>
                )}</form.Field>
              ))}
            </Section>
          )}

          {type === CipherType.Identity && (
            <Section title="Identity">
              {IDENTITY_KEYS.map((k) => (
                <form.Field key={k} name={`identity.${k}`}>{(f) => (
                  <Row label={LABELS[k] ?? k} htmlFor={`f-${k}`}><Input id={`f-${k}`} autoComplete="off" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} /></Row>
                )}</form.Field>
              ))}
            </Section>
          )}

          <Section title="Notes">
            <form.Field name="notes">{(f) => (
              <Row label="Notes" htmlFor="f-notes"><Textarea id="f-notes" rows={type === CipherType.SecureNote ? 8 : 3} value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} /></Row>
            )}</form.Field>
          </Section>

          <Section title="Custom fields">
            <form.Field name="fields" mode="array">{(f) => (
              <div className="flex flex-col gap-2">
                {f.state.value.map((_, i) => (
                  <div key={i} className="flex items-center gap-1">
                    <form.Field name={`fields[${i}].name`}>{(nf) => <Input aria-label={`Field ${i + 1} name`} placeholder="Name" value={nf.state.value} onChange={(e) => nf.handleChange(e.target.value)} />}</form.Field>
                    <form.Field name={`fields[${i}].value`}>{(vf) => <Input aria-label={`Field ${i + 1} value`} placeholder="Value" value={vf.state.value} onChange={(e) => vf.handleChange(e.target.value)} />}</form.Field>
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remove field ${i + 1}`} onClick={() => f.removeValue(i)}><X /></Button>
                  </div>
                ))}
                <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => f.pushValue({ name: '', value: '', type: 0 })}><Plus />Add field</Button>
              </div>
            )}</form.Field>
          </Section>

          <Section title="Options">
            <form.Field name="favorite">{(f) => (
              <label className="flex items-center justify-between gap-4 text-[13px]">Favorite<Switch checked={f.state.value} onCheckedChange={(v) => f.handleChange(v)} aria-label="Favorite" /></label>
            )}</form.Field>
            <form.Field name="reprompt">{(f) => (
              <label className="flex items-center justify-between gap-4 text-[13px]">Ask for master password before use<Switch checked={f.state.value} onCheckedChange={(v) => f.handleChange(v)} aria-label="Require master password" /></label>
            )}</form.Field>
          </Section>
          {error && <p role="alert" className="text-destructive text-xs">{error}</p>}
        </div>
      </div>

      <footer className="border-border bg-background flex shrink-0 justify-end gap-2 border-t px-5 py-3">
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <form.Subscribe selector={(s) => s.isSubmitting}>{(busy) => (
          <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Save</Button>
        )}</form.Subscribe>
      </footer>
    </form>
  );
}

export function Editor({ id, type }: { id?: string; type?: number }) {
  const nav = useNavigate();
  const q = useQuery({ ...cipherQ(id ?? ''), enabled: !!id });
  const cancel = () => void nav(id ? { to: '/item/$id', params: { id } } : { to: '/' });
  const done = (savedId: string) => void nav({ to: '/item/$id', params: { id: savedId }, replace: true });
  if (id && q.isPending) return <div className="flex flex-col gap-3 p-4"><Skeleton className="h-9" /><Skeleton className="h-32" /></div>;
  if (id && q.isError) return <p role="alert" className="text-destructive p-4 text-sm">{q.error.message}</p>;
  return <EditorForm key={id ?? `new-${type}`} type={q.data?.type ?? type ?? CipherType.Login} existing={q.data} onDone={done} onCancel={cancel} />;
}
