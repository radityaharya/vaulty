import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker, useNavigate } from '@tanstack/react-router';
import { useForm } from '@tanstack/react-form';
import { Eye, EyeOff, KeyRound, Loader2, Plus, Trash2, WandSparkles, X } from 'lucide-react';
import { hostsOf } from '@/lib/hosts';
import { send, type CipherInput } from '@/lib/messages';
import { CARD_KEYS, CipherType, IDENTITY_KEYS, type CipherView, type IdentityKey } from '@vaulty/core/vault/types';
import { Button } from '@vaulty/ui/primitives/button';
import { Input } from '@vaulty/ui/primitives/input';
import { Select } from '@vaulty/ui/primitives/select';
import { Switch } from '@vaulty/ui/primitives/switch';
import { Skeleton } from '@vaulty/ui/primitives/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@vaulty/ui/primitives/dialog';
import { cn } from '@vaulty/ui/lib/utils';
import { cipherQ, listQ } from '../lib/queries';
import { overlayOpen } from '../lib/overlay';
import { getDraft, setDraft, type Draft } from '../lib/ui-store';
import { typeLabel } from '../lib/format';
import { meterValue } from '../lib/health';
import { PasswordGate } from '../components/PasswordGate';
import { ItemIcon } from '../components/ItemIcon';
import { Generator } from '../components/Generator';
import { toast, toastUndo } from '../components/toast';
import { FieldGroup, FieldRow } from '../components/vaulty/field-group';
import { StrengthMeter } from '../components/vaulty/strength-meter';

interface Values {
  name: string; notes: string; folderId: string; favorite: boolean; reprompt: boolean;
  username: string; password: string; totp: string; uris: { uri: string; match: number | null }[];
  card: Record<(typeof CARD_KEYS)[number], string>;
  identity: Record<IdentityKey, string>;
  fields: CipherInput['fields'];
}

const blank = <T extends string>(keys: readonly T[]) => Object.fromEntries(keys.map((k) => [k, ''])) as Record<T, string>;

function initial(type: number, c?: CipherView, draft?: Draft | null): Values {
  return {
    name: c?.name ?? draft?.name ?? '', notes: c?.notes ?? '', folderId: c?.folderId ?? '', favorite: c?.favorite ?? false, reprompt: (c?.reprompt ?? 0) === 1,
    username: c?.login?.username ?? '', password: c?.login?.password ?? '', totp: c?.login?.totp ?? '',
    uris: c?.login?.uris.length ? c.login.uris.map((u) => ({ uri: u.uri, match: u.match ?? null })) : type === CipherType.Login ? [{ uri: draft?.uri ?? '', match: null }] : [],
    card: { ...blank(CARD_KEYS), ...(c?.card ?? {}) },
    identity: { ...blank(IDENTITY_KEYS), ...(c?.identity ?? {}) },
    fields: c?.fields.map((f) => ({ name: f.name, value: f.value, type: f.type, linkedId: f.linkedId ?? null })) ?? [],
  };
}

const LABELS: Record<string, string> = {
  cardholderName: 'Cardholder name', brand: 'Brand', number: 'Number', expMonth: 'Expiry month', expYear: 'Expiry year', code: 'Security code',
  title: 'Title', firstName: 'First name', middleName: 'Middle name', lastName: 'Last name', address1: 'Address 1', address2: 'Address 2', address3: 'Address 3',
  city: 'City', state: 'State', postalCode: 'Postal code', country: 'Country', company: 'Company', email: 'Email', phone: 'Phone',
  ssn: 'SSN', username: 'Username', passportNumber: 'Passport number', licenseNumber: 'License number',
};
const MATCHES: [number, string][] = [[0, 'Domain'], [1, 'Host'], [2, 'Starts with'], [3, 'Exact'], [4, 'Regex'], [5, 'Never']];
const FIELD_TYPES = [[0, 'Text'], [1, 'Hidden'], [2, 'Checkbox']] as const;

const ROW = 'relative flex min-h-[58px] items-center gap-0.5 pr-2 first:rounded-t-xl last:rounded-b-xl has-[input:focus,textarea:focus]:z-10 has-[input:focus,textarea:focus]:shadow-[inset_0_0_0_1.5px_var(--foreground),0_0_0_3px_var(--ring-halo)]';
const BARE = 'w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground';

function Group({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section>
      {title && <h3 className="mb-1.5 px-1 text-xs font-semibold text-muted-foreground">{title}</h3>}
      <FieldGroup className="border-input">{children}</FieldGroup>
    </section>
  );
}

/** Looks like a row on the item page, but the value can be typed. The input fills the row, so a click anywhere lands in it. */
function EditRow({ label, id, aside, trailing, className, ...input }: { label: string; id: string; aside?: React.ReactNode; trailing?: React.ReactNode } & React.ComponentProps<'input'>) {
  return (
    <div className={ROW}>
      <div className="pointer-events-none absolute left-3.5 top-[9px] flex items-center gap-2 text-xs font-medium text-muted-foreground"><label htmlFor={id}>{label}</label>{aside}</div>
      <input id={id} autoComplete="off" className={cn(BARE, 'h-[58px] pl-3.5 pt-[22px]', className)} {...input} />
      {trailing}
    </div>
  );
}

function Strength({ password }: { password: string }) {
  const q = useQuery({ queryKey: ['strength', password], queryFn: () => send<number>({ t: 'strength', password }), enabled: !!password, gcTime: 0, placeholderData: (p) => p });
  if (!password || q.data === undefined) return null;
  return <><StrengthMeter value={meterValue(q.data)} /><span className="text-2xs">{password.length} chars</span></>;
}

function EditorForm({ type, existing, onDone, onCancel }: { type: number; existing?: CipherView; onDone: (id: string) => void; onCancel: () => void }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const { data: list } = useQuery(listQ);
  const [gen, setGen] = useState(false);
  const [shown, setShown] = useState(false);
  const [error, setError] = useState('');
  const [start] = useState(() => initial(type, existing, existing ? null : getDraft()));
  useEffect(() => () => setDraft(null), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !overlayOpen()) onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const form = useForm({
    defaultValues: start,
    onSubmit: async ({ value: v }) => {
      setError('');
      const input: CipherInput = {
        id: existing?.id ?? null, type, name: v.name.trim(), notes: v.notes,
        folderId: v.folderId || null, organizationId: existing?.organizationId ?? null, collectionIds: existing?.collectionIds ?? [],
        favorite: v.favorite, reprompt: v.reprompt ? 1 : 0,
        fields: v.fields.filter((f) => f.type === 3 || f.name.trim() || f.value),
        ...(type === CipherType.Login && { login: { username: v.username, password: v.password, totp: v.totp.trim(), uris: v.uris.filter((u) => u.uri.trim()).map((u) => ({ uri: u.uri.trim(), match: u.match })) } }),
        ...(type === CipherType.Card && { card: v.card }),
        ...(type === CipherType.Identity && { identity: v.identity }),
      };
      try {
        const id = await send<string>({ t: 'saveCipher', cipher: input });
        await qc.invalidateQueries();
        toast(existing ? 'Changes saved' : 'Item created');
        leaving.current = true;
        onDone(id);
      } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    },
  });

  // Any way out of a changed form asks first: Escape, the close button, or picking another item.
  const leaving = useRef(false);
  const blocker = useBlocker({ shouldBlockFn: () => form.state.isDirty && !leaving.current, enableBeforeUnload: false, withResolver: true });

  async function trash() {
    leaving.current = true;
    try { await send({ t: 'deleteCipher', id: existing!.id, permanent: false }); await qc.invalidateQueries(); void nav({ to: '/', replace: true }); toastUndo('Moved to trash', async () => { await send({ t: 'restoreCipher', id: existing!.id }); await qc.invalidateQueries(); }); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  const save = (
    <form.Subscribe selector={(s) => s.isSubmitting}>{(busy) => (
      <Button type="submit" size="sm" className="px-4" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Save</Button>
    )}</form.Subscribe>
  );

  return (
    <>
    <Dialog open={blocker.status === 'blocked'} onOpenChange={(open) => { if (!open) blocker.reset?.(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Discard your changes?</DialogTitle>
          <DialogDescription>What you changed here has not been saved.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => blocker.reset?.()}>Keep editing</Button>
          <Button type="button" variant="destructive" onClick={() => blocker.proceed?.()}>Discard</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void form.handleSubmit(); }} className="flex h-full flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-1 px-3">
        <Button type="button" variant="ghost" size="icon" aria-label="Cancel" title="Cancel" onClick={onCancel}><X /></Button>
        <h2 className="min-w-0 flex-1 truncate px-1 text-sm font-semibold">{existing ? 'Edit' : 'New'} {typeLabel(type).toLowerCase()}</h2>
        <form.Subscribe selector={(s) => s.isDirty}>{(dirty) => dirty && <span className="px-2 text-xs text-muted-foreground">Unsaved</span>}</form.Subscribe>
        {save}
      </header>
      {error && <p role="alert" className="px-4 pb-3 text-xs text-destructive-text">{error}</p>}

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-3 px-4 pb-4 pt-1">
          <div className="flex items-center gap-3.5">
            <form.Subscribe selector={(s) => s.values.name}>{(name) => <ItemIcon type={type} name={name || typeLabel(type)} hosts={hostsOf(existing?.login?.uris)} size="lg" emphasis />}</form.Subscribe>
            <div className="min-w-0 flex-1">
              <form.Field name="name" validators={{ onSubmit: ({ value }) => (value.trim() ? undefined : 'Name is required') }}>{(f) => {
                const bad = f.state.meta.errors.length > 0;
                return (
                  <>
                    <Input id="f-name" autoFocus aria-label="Name" placeholder="Name" autoComplete="off" className="h-11 font-display text-lg font-bold" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} aria-invalid={bad} aria-describedby={bad ? 'f-name-error' : undefined} />
                    {bad && <p id="f-name-error" role="alert" className="mt-1 text-xs text-destructive-text">{String(f.state.meta.errors[0])}</p>}
                  </>
                );
              }}</form.Field>
              <form.Field name="folderId">{(f) => (
                <Select id="f-folder" aria-label="Folder" size="sm" className="mt-1 max-w-full border-transparent bg-transparent text-xs text-muted-foreground" value={f.state.value} onChange={f.handleChange} options={[['', 'No folder'], ...(list?.folders ?? []).map((fo) => [fo.id, fo.name] as const)]} />
              )}</form.Field>
            </div>
          </div>

          {type === CipherType.Login && (
            <Group>
              <form.Field name="username">{(f) => <EditRow id="f-user" label="Username" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} />}</form.Field>
              <form.Field name="password">{(f) => (
                <>
                  <EditRow id="f-pass" label="Password" aside={<Strength password={f.state.value} />} spellCheck={false} type={shown ? 'text' : 'password'} className="font-mono" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)}
                    trailing={<>
                      <Button type="button" variant="ghost" size="icon" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown(!shown)}>{shown ? <EyeOff /> : <Eye />}</Button>
                      <Button type="button" variant={gen ? 'default' : 'ghost'} size="icon" aria-label="Generate password" title="Generate password" aria-expanded={gen} onClick={() => setGen((g) => !g)}><WandSparkles /></Button>
                    </>} />
                  {gen && <div className="p-2"><Generator onUse={(v) => { f.handleChange(v); setShown(true); setGen(false); }} /></div>}
                </>
              )}</form.Field>
              <form.Field name="totp">{(f) => <EditRow id="f-totp" label="Authenticator key" spellCheck={false} placeholder="Secret or otpauth:// link" className="font-mono placeholder:font-sans" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} />}</form.Field>
              {existing?.login?.fido2Credentials.map((p) => (
                <FieldRow key={p.credentialId} label="Passkey" value={`${p.userDisplayName || p.userName || p.rpId} · ${p.rpId}`}
                  leading={<span className="grid size-8 place-items-center rounded-md bg-brand text-brand-foreground"><KeyRound className="size-3.5" /></span>} />
              ))}
              <form.Field name="uris" mode="array">{(f) => (
                <>
                  {f.state.value.map((_, i) => (
                    <form.Field key={i} name={`uris[${i}].uri`}>{(uf) => (
                      <EditRow id={`f-uri-${i}`} label={i === 0 ? 'Website' : `Website ${i + 1}`} aria-label={`Website ${i + 1}`} inputMode="url" spellCheck={false} placeholder="https://" value={uf.state.value} onChange={(e) => uf.handleChange(e.target.value)}
                        trailing={<>
                          <form.Field name={`uris[${i}].match`}>{(mf) => (
                            <Select aria-label={`Match for website ${i + 1}`} size="sm" className="shrink-0 border-transparent bg-transparent text-xs text-muted-foreground" value={mf.state.value ?? -1} onChange={(v) => mf.handleChange(v === -1 ? null : v)} options={[[-1, 'Default match'], ...MATCHES]} />
                          )}</form.Field>
                          <Button type="button" variant="ghost" size="icon" aria-label={`Remove website ${i + 1}`} onClick={() => f.removeValue(i)}><X /></Button>
                        </>} />
                    )}</form.Field>
                  ))}
                  <div className="px-1.5 py-1"><Button type="button" variant="ghost" size="sm" onClick={() => f.pushValue({ uri: '', match: null })}><Plus />Add website</Button></div>
                </>
              )}</form.Field>
            </Group>
          )}

          {type === CipherType.Card && (
            <Group>
              {CARD_KEYS.map((k) => (
                <form.Field key={k} name={`card.${k}`}>{(f) => <EditRow id={`f-${k}`} label={LABELS[k]!} className={k === 'number' || k === 'code' ? 'font-mono' : undefined} value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} />}</form.Field>
              ))}
            </Group>
          )}

          {type === CipherType.Identity && (
            <Group>
              {IDENTITY_KEYS.map((k) => (
                <form.Field key={k} name={`identity.${k}`}>{(f) => <EditRow id={`f-${k}`} label={LABELS[k] ?? k} value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} />}</form.Field>
              ))}
            </Group>
          )}

          <Group title="Notes">
            <form.Field name="notes">{(f) => (
              <div className={cn(ROW, 'pr-0')}><textarea id="f-notes" aria-label="Notes" rows={type === CipherType.SecureNote ? 8 : 2} className={cn(BARE, 'field-sizing-content block min-h-[58px] resize-none px-3.5 py-3')} value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} /></div>
            )}</form.Field>
          </Group>

          <Group title="Custom fields">
            <form.Field name="fields" mode="array">{(f) => (
              <>
                {f.state.value.map((field, i) => (
                  <div key={i} className={ROW}>
                    <div className="min-w-0 flex-1 py-[7px] pl-3.5">
                      <form.Field name={`fields[${i}].name`}>{(nf) => <input aria-label={`Field ${i + 1} name`} placeholder="Field name" autoComplete="off" className={cn(BARE, 'h-5 text-xs font-medium text-muted-foreground')} value={nf.state.value} onChange={(e) => nf.handleChange(e.target.value)} />}</form.Field>
                      {field.type === 3 ? <p className="text-sm">Linked to another field</p> : field.type !== 2 && (
                        <form.Field name={`fields[${i}].value`}>{(vf) => <input aria-label={`Field ${i + 1} value`} placeholder="Value" autoComplete="off" type={field.type === 1 ? 'password' : 'text'} className={cn(BARE, 'h-6', field.type === 1 && 'font-mono placeholder:font-sans')} value={vf.state.value} onChange={(e) => vf.handleChange(e.target.value)} />}</form.Field>
                      )}
                    </div>
                    {field.type === 2 && <form.Field name={`fields[${i}].value`}>{(vf) => <Switch aria-label={`Field ${i + 1} value`} className="mr-2" checked={vf.state.value === 'true'} onCheckedChange={(v) => vf.handleChange(String(v))} />}</form.Field>}
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remove field ${i + 1}`} onClick={() => f.removeValue(i)}><X /></Button>
                  </div>
                ))}
                <div className="flex gap-1 px-1.5 py-1">
                  {FIELD_TYPES.map(([t, label]) => <Button key={t} type="button" variant="ghost" size="sm" onClick={() => f.pushValue({ name: '', value: t === 2 ? 'false' : '', type: t })}><Plus />{label}</Button>)}
                </div>
              </>
            )}</form.Field>
          </Group>

          <Group>
            <form.Field name="favorite">{(f) => (
              <label className="flex h-12 items-center justify-between gap-4 px-3.5 text-sm">Favorite<Switch checked={f.state.value} onCheckedChange={(v) => f.handleChange(v)} aria-label="Favorite" /></label>
            )}</form.Field>
            <form.Field name="reprompt">{(f) => (
              <label className="flex h-12 items-center justify-between gap-4 px-3.5 text-sm">Ask for master password before use<Switch checked={f.state.value} onCheckedChange={(v) => f.handleChange(v)} aria-label="Require master password" /></label>
            )}</form.Field>
          </Group>
          {existing && <Button type="button" variant="destructive-ghost" size="sm" className="self-start" onClick={() => void trash()}><Trash2 />Move to trash</Button>}
        </div>
      </div>
    </form>
    </>
  );
}

export function Editor({ id, type }: { id?: string; type?: number }) {
  const nav = useNavigate();
  const q = useQuery({ ...cipherQ(id ?? ''), enabled: !!id });
  const cancel = () => void nav(id ? { to: '/item/$id', params: { id } } : { to: '/' });
  const done = (savedId: string) => void nav({ to: '/item/$id', params: { id: savedId }, replace: true });
  if (id && q.isPending) return <div className="flex flex-col gap-3 p-4"><Skeleton className="h-9" /><Skeleton className="h-32" /></div>;
  if (id && q.isError) return <p role="alert" className="p-4 text-destructive-text">{q.error.message}</p>;
  if (q.data?.needsPassword) return <div className="pt-4"><PasswordGate id={q.data.id} /></div>;
  return <EditorForm key={id ?? `new-${type}`} type={q.data?.type ?? type ?? CipherType.Login} existing={q.data} onDone={done} onCancel={cancel} />;
}
