import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker, useNavigate } from '@tanstack/react-router';
import { useForm } from '@tanstack/react-form';
import { Eye, EyeOff, KeyRound, Loader2, Plus, Trash2, WandSparkles, X } from 'lucide-react';
import { send, type CipherInput } from '@/lib/messages';
import { CARD_KEYS, CipherType, IDENTITY_KEYS, type CipherView, type IdentityKey } from '@vaulty/core/vault/types';
import { Button } from '@vaulty/ui/primitives/button';
import { Input } from '@vaulty/ui/primitives/input';
import { Textarea } from '@vaulty/ui/primitives/textarea';
import { Switch } from '@vaulty/ui/primitives/switch';
import { Skeleton } from '@vaulty/ui/primitives/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@vaulty/ui/primitives/dialog';
import { cn } from '@vaulty/ui/lib/utils';
import { cipherQ, listQ } from '../lib/queries';
import { getDraft, setDraft, type Draft } from '../lib/ui-store';
import { typeLabel } from '../lib/format';
import { meterValue } from '../lib/health';
import { PasswordGate } from '../components/PasswordGate';
import { ItemIcon } from '../components/ItemIcon';
import { Generator } from '../components/Generator';
import { toast } from '../components/toast';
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
const select = 'h-10 rounded-lg border border-input bg-card px-2.5 text-[13px]';

function Row({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={htmlFor} className="text-xs font-semibold">{label}</label>
      {children}
    </div>
  );
}
const Heading = ({ children }: { children: React.ReactNode }) => <h3 className="mt-2 text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">{children}</h3>;

function Strength({ password }: { password: string }) {
  const q = useQuery({ queryKey: ['strength', password], queryFn: () => send<number>({ t: 'strength', password }), enabled: !!password, gcTime: 0, placeholderData: (p) => p });
  if (!password || q.data === undefined) return null;
  return <div className="flex items-center gap-2"><StrengthMeter value={meterValue(q.data)} /><span className="text-[11px] text-muted-foreground">{password.length} chars</span></div>;
}

function EditorForm({ type, existing, onDone, onCancel }: { type: number; existing?: CipherView; onDone: (id: string) => void; onCancel: () => void }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const { data: list } = useQuery(listQ);
  const [gen, setGen] = useState(false);
  const [shown, setShown] = useState(false);
  const [error, setError] = useState('');
  const [start] = useState(() => initial(type, existing, existing ? null : getDraft()));
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => () => setDraft(null), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role=dialog], [role=menu]')) onCancel(); };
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
    try { await send({ t: 'deleteCipher', id: existing!.id, permanent: false }); await qc.invalidateQueries(); toast('Moved to trash'); void nav({ to: '/', replace: true }); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  const save = (
    <form.Subscribe selector={(s) => s.isSubmitting}>{(busy) => (
      <Button type="submit" size="sm" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Save</Button>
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
      <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-border px-3">
        <Button type="button" variant="ghost" size="icon" aria-label="Cancel" onClick={onCancel}><X /></Button>
        <h2 className="min-w-0 flex-1 truncate font-display text-base font-bold">{existing ? 'Edit' : 'New'} {typeLabel(type).toLowerCase()}</h2>
        <form.Subscribe selector={(s) => s.isDirty}>{(dirty) => dirty && <span className="text-[11.5px] text-muted-foreground">Unsaved</span>}</form.Subscribe>
      </header>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[480px] flex-col gap-3 px-3.5 py-3.5">
          <form.Field name="name" validators={{ onSubmit: ({ value }) => (value.trim() ? undefined : 'Name is required') }}>
            {(f) => (
              <div className="flex items-end gap-3">
                <ItemIcon type={type} name={f.state.value || typeLabel(type)} size="lg" emphasis />
                <div className="min-w-0 flex-1">
                  <Row label="Name" htmlFor="f-name">
                    <Input id="f-name" autoFocus value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} aria-invalid={f.state.meta.errors.length > 0} />
                  </Row>
                  {f.state.meta.errors.length > 0 && <p role="alert" className="mt-1 text-xs text-destructive-text">{String(f.state.meta.errors[0])}</p>}
                </div>
              </div>
            )}
          </form.Field>
          <form.Field name="folderId">{(f) => (
            <Row label="Folder" htmlFor="f-folder">
              <select id="f-folder" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} className={select}>
                <option value="">No folder</option>
                {list?.folders.map((fo) => <option key={fo.id} value={fo.id}>{fo.name}</option>)}
              </select>
            </Row>
          )}</form.Field>

          {type === CipherType.Login && (
            <>
              <Heading>Login</Heading>
              <form.Field name="username">{(f) => (
                <Row label="Username" htmlFor="f-user"><Input id="f-user" autoComplete="off" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} /></Row>
              )}</form.Field>
              <form.Field name="password">{(f) => (
                <Row label="Password" htmlFor="f-pass">
                  <div className="field-focus flex h-10 items-center gap-1 rounded-lg border border-input bg-card pl-3 pr-1">
                    <input id="f-pass" autoComplete="off" spellCheck={false} type={shown ? 'text' : 'password'} className="h-full min-w-0 flex-1 bg-transparent font-mono text-[13.5px] outline-none" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} />
                    <Button type="button" variant="ghost" size="icon" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown(!shown)}>{shown ? <EyeOff /> : <Eye />}</Button>
                    <Button type="button" variant={gen ? 'default' : 'ghost'} size="icon" aria-label="Generate password" aria-expanded={gen} onClick={() => setGen((g) => !g)}><WandSparkles /></Button>
                  </div>
                  <Strength password={f.state.value} />
                  {gen && <Generator onUse={(v) => { f.handleChange(v); setShown(true); setGen(false); }} />}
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
                      <div key={i} className="flex items-center gap-1.5">
                        <form.Field name={`uris[${i}].uri`}>{(uf) => <Input aria-label={`Website ${i + 1}`} placeholder="https://" value={uf.state.value} onChange={(e) => uf.handleChange(e.target.value)} />}</form.Field>
                        <form.Field name={`uris[${i}].match`}>{(mf) => (
                          <select aria-label={`Match for website ${i + 1}`} className={cn(select, 'w-[104px] shrink-0')} value={mf.state.value ?? ''} onChange={(e) => mf.handleChange(e.target.value === '' ? null : Number(e.target.value))}>
                            <option value="">Default</option>
                            {MATCHES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                          </select>
                        )}</form.Field>
                        <Button type="button" variant="ghost" size="icon" aria-label={`Remove website ${i + 1}`} onClick={() => f.removeValue(i)}><X /></Button>
                      </div>
                    ))}
                    <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => f.pushValue({ uri: '', match: null })}><Plus />Add website</Button>
                  </div>
                </Row>
              )}</form.Field>
              {existing?.login?.fido2Credentials.map((p) => (
                <div key={p.credentialId} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
                  <span className="grid size-8 place-items-center rounded-md bg-brand text-brand-foreground"><KeyRound className="size-3.5" /></span>
                  <div className="min-w-0"><div className="text-[13px] font-semibold">Passkey</div><div className="truncate text-xs text-muted-foreground">{p.userName || p.rpId} · {p.rpId}</div></div>
                </div>
              ))}
            </>
          )}

          {type === CipherType.Card && (
            <>
              <Heading>Card details</Heading>
              {CARD_KEYS.map((k) => (
                <form.Field key={k} name={`card.${k}`}>{(f) => (
                  <Row label={LABELS[k]!} htmlFor={`f-${k}`}><Input id={`f-${k}`} autoComplete="off" className={k === 'number' || k === 'code' ? 'font-mono' : ''} value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} /></Row>
                )}</form.Field>
              ))}
            </>
          )}

          {type === CipherType.Identity && (
            <>
              <Heading>Identity</Heading>
              {IDENTITY_KEYS.map((k) => (
                <form.Field key={k} name={`identity.${k}`}>{(f) => (
                  <Row label={LABELS[k] ?? k} htmlFor={`f-${k}`}><Input id={`f-${k}`} autoComplete="off" value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} /></Row>
                )}</form.Field>
              ))}
            </>
          )}

          <Heading>Custom fields</Heading>
          <form.Field name="fields" mode="array">{(f) => (
            <div className="flex flex-col gap-2">
              {f.state.value.map((field, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <form.Field name={`fields[${i}].name`}>{(nf) => <Input aria-label={`Field ${i + 1} name`} placeholder="Name" className="w-[38%]" value={nf.state.value} onChange={(e) => nf.handleChange(e.target.value)} />}</form.Field>
                  <form.Field name={`fields[${i}].value`}>{(vf) => field.type === 2
                    ? <span className="flex flex-1 items-center pl-1"><Switch aria-label={`Field ${i + 1} value`} checked={vf.state.value === 'true'} onCheckedChange={(v) => vf.handleChange(String(v))} /></span>
                    : field.type === 3 ? <span className="flex-1 px-3 text-xs text-muted-foreground">Linked to another field</span>
                    : <Input aria-label={`Field ${i + 1} value`} placeholder="Value" type={field.type === 1 ? 'password' : 'text'} value={vf.state.value} onChange={(e) => vf.handleChange(e.target.value)} />}</form.Field>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove field ${i + 1}`} onClick={() => f.removeValue(i)}><X /></Button>
                </div>
              ))}
              <div className="flex gap-1.5">
                {FIELD_TYPES.map(([t, label]) => (
                  <button key={t} type="button" onClick={() => f.pushValue({ name: '', value: t === 2 ? 'false' : '', type: t })} className="flex h-7 items-center gap-1 rounded-full border border-input px-3 text-xs font-medium hover:bg-accent"><Plus className="size-3" />{label}</button>
                ))}
              </div>
            </div>
          )}</form.Field>

          <form.Field name="notes">{(f) => (
            <Row label="Notes" htmlFor="f-notes"><Textarea id="f-notes" rows={type === CipherType.SecureNote ? 8 : 3} value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} /></Row>
          )}</form.Field>

          <div className="divide-y divide-border/60 rounded-xl border border-border bg-card">
            <form.Field name="favorite">{(f) => (
              <label className="flex h-11 items-center justify-between gap-4 px-3.5 text-[13px]">Favorite<Switch checked={f.state.value} onCheckedChange={(v) => f.handleChange(v)} aria-label="Favorite" /></label>
            )}</form.Field>
            <form.Field name="reprompt">{(f) => (
              <label className="flex h-11 items-center justify-between gap-4 px-3.5 text-[13px]">Ask for master password before use<Switch checked={f.state.value} onCheckedChange={(v) => f.handleChange(v)} aria-label="Require master password" /></label>
            )}</form.Field>
          </div>
          {error && <p role="alert" className="text-xs text-destructive-text">{error}</p>}
        </div>
      </div>

      <footer className="flex shrink-0 items-center gap-2 border-t border-border px-3 py-2.5">
        {existing && <Button type="button" variant="destructive-ghost" size="sm" onClick={() => void trash()}><Trash2 />Move to trash</Button>}
        <span className="flex-1" />
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>Cancel</Button>
        {save}
      </footer>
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
