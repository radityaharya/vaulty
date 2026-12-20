import { useCallback, useEffect, useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { send } from '@/lib/messages';
import { DEFAULT_PASSPHRASE, DEFAULT_PASSWORD, type PassphraseOptions, type PasswordOptions } from '@vaulty/core/generator';
import { Button } from '@vaulty/ui/primitives/button';
import { Input } from '@vaulty/ui/primitives/input';
import { Switch } from '@vaulty/ui/primitives/switch';
import { cn } from '@vaulty/ui/lib/utils';

type Mode = 'password' | 'passphrase';
const KEY = 'vaulty.generator';

function load(): { mode: Mode; pw: PasswordOptions; pp: PassphraseOptions } {
  try { return { mode: 'password', pw: DEFAULT_PASSWORD, pp: DEFAULT_PASSPHRASE, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; }
  catch { return { mode: 'password', pw: DEFAULT_PASSWORD, pp: DEFAULT_PASSPHRASE }; }
}

function Toggle({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cn('flex items-center justify-between text-xs', disabled && 'opacity-50')}>
      {label}<Switch checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={label} />
    </label>
  );
}

export function Generator({ onUse, onClose }: { onUse: (v: string) => void; onClose: () => void }) {
  const [s, setS] = useState(load);
  const [value, setValue] = useState('');
  const [err, setErr] = useState('');

  const run = useCallback(async () => {
    try {
      setErr('');
      setValue(s.mode === 'password'
        ? await send<string>({ t: 'generate', kind: 'password', opts: s.pw })
        : await send<string>({ t: 'generate', kind: 'passphrase', opts: s.pp }));
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }, [s]);

  useEffect(() => { void run(); localStorage.setItem(KEY, JSON.stringify(s)); }, [run, s]);

  const pw = s.pw, pp = s.pp;
  const setPw = (p: Partial<PasswordOptions>) => setS({ ...s, pw: { ...pw, ...p } });
  const setPp = (p: Partial<PassphraseOptions>) => setS({ ...s, pp: { ...pp, ...p } });
  const noClass = !pw.lowercase && !pw.uppercase && !pw.numbers && !pw.special;

  return (
    <div role="group" aria-label="Password generator" className="border-border bg-muted/30 animate-in-fast mt-1 flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex gap-1 rounded-lg bg-muted p-0.5 text-xs font-medium">
        {(['password', 'passphrase'] as const).map((m) => (
          <button key={m} type="button" aria-pressed={s.mode === m} onClick={() => setS({ ...s, mode: m })}
            className={cn('flex-1 rounded-md py-1 capitalize transition-colors', s.mode === m ? 'bg-background shadow-sm' : 'text-muted-foreground')}>{m}</button>
        ))}
      </div>
      <div className="flex items-center gap-1">
        <output data-testid="generated" className="bg-muted/60 min-h-9 min-w-0 flex-1 rounded-md px-2.5 py-2 font-mono text-[13px] break-all">{noClass && s.mode === 'password' ? 'Pick at least one character set' : value}</output>
        <Button type="button" variant="ghost" size="icon" aria-label="Regenerate" onClick={() => void run()}><RefreshCw /></Button>
      </div>
      {err && <p role="alert" className="text-destructive text-xs">{err}</p>}
      {s.mode === 'password' ? (
        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-3 text-xs">
            <span className="w-14">Length</span>
            <input type="range" min={8} max={64} value={pw.length} onChange={(e) => setPw({ length: +e.target.value })} className="accent-primary flex-1" aria-label="Length" />
            <span className="w-6 text-right tabular-nums">{pw.length}</span>
          </label>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
            <Toggle label="A–Z" checked={pw.uppercase} onChange={(v) => setPw({ uppercase: v })} />
            <Toggle label="a–z" checked={pw.lowercase} onChange={(v) => setPw({ lowercase: v })} />
            <Toggle label="0–9" checked={pw.numbers} onChange={(v) => setPw({ numbers: v })} />
            <Toggle label="!@#$" checked={pw.special} onChange={(v) => setPw({ special: v })} />
          </div>
          <Toggle label="Avoid ambiguous characters" checked={pw.avoidAmbiguous} onChange={(v) => setPw({ avoidAmbiguous: v })} />
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-3 text-xs">
            <span className="w-14">Words</span>
            <input type="range" min={3} max={10} value={pp.numWords} onChange={(e) => setPp({ numWords: +e.target.value })} className="accent-primary flex-1" aria-label="Words" />
            <span className="w-6 text-right tabular-nums">{pp.numWords}</span>
          </label>
          <label className="flex items-center justify-between text-xs">Separator
            <Input value={pp.wordSeparator} maxLength={1} onChange={(e) => setPp({ wordSeparator: e.target.value })} className="h-7 w-12 text-center" aria-label="Separator" /></label>
          <Toggle label="Capitalize" checked={pp.capitalize} onChange={(v) => setPp({ capitalize: v })} />
          <Toggle label="Include number" checked={pp.includeNumber} onChange={(v) => setPp({ includeNumber: v })} />
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
        <Button type="button" size="sm" disabled={!value || (noClass && s.mode === 'password')} onClick={() => { onUse(value); onClose(); }}><Check />Use</Button>
      </div>
    </div>
  );
}
