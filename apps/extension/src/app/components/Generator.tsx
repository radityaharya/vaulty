import { useCallback, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy, RefreshCw } from 'lucide-react';
import { send } from '@/lib/messages';
import { DEFAULT_PASSPHRASE, DEFAULT_PASSWORD, type PassphraseOptions, type PasswordOptions } from '@vaulty/core/generator';
import { Input } from '@vaulty/ui/primitives/input';
import { Switch } from '@vaulty/ui/primitives/switch';
import { cn } from '@vaulty/ui/lib/utils';
import { useCopy } from '../lib/use-settings';
import { meterValue } from '../lib/health';
import { StrengthMeter } from './vaulty/strength-meter';

type Mode = 'password' | 'passphrase';
const KEY = 'vaulty.generator';

function load(): { mode: Mode; pw: PasswordOptions; pp: PassphraseOptions } {
  try { return { mode: 'password', pw: DEFAULT_PASSWORD, pp: DEFAULT_PASSPHRASE, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; }
  catch { return { mode: 'password', pw: DEFAULT_PASSWORD, pp: DEFAULT_PASSPHRASE }; }
}

const Colored = ({ text }: { text: string }) => (
  <>{[...text].map((ch, i) => <span key={i} className={/\d/.test(ch) ? 'text-brand' : /[^\p{L}\d\s]/u.test(ch) ? 'text-[#FFB38A]' : undefined}>{ch}</span>)}</>
);

function Toggle({ label, sample, checked, onChange }: { label: string; sample?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex h-[42px] items-center justify-between gap-3 px-3.5 text-[13px]">
      <span>{label} {sample && <span className="font-mono text-muted-foreground">{sample}</span>}</span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  );
}

function Slider({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="rounded-xl border border-border bg-card px-3.5 py-3">
      <div className="mb-2 flex items-center justify-between text-[13px] font-medium">
        {label}<span className="rounded-xs bg-secondary px-2 py-0.5 font-mono text-xs tabular-nums">{value}</span>
      </div>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(+e.target.value)} aria-label={label} className="w-full accent-[var(--primary)]" />
    </div>
  );
}

/** Used by the Generate screen, and inside the editor when `onUse` is given. */
export function Generator({ onUse }: { onUse?: (v: string) => void }) {
  const copy = useCopy();
  const [s, setS] = useState(load);
  const [value, setValue] = useState('');
  const [err, setErr] = useState('');

  const run = useCallback(async () => {
    try {
      setErr('');
      setValue(s.mode === 'password'
        ? await send<string>({ t: 'generate', kind: 'password', opts: s.pw })
        : await send<string>({ t: 'generate', kind: 'passphrase', opts: s.pp }));
    } catch (e) { setValue(''); setErr(e instanceof Error ? e.message : String(e)); }
  }, [s]);
  useEffect(() => { void run(); localStorage.setItem(KEY, JSON.stringify(s)); }, [run, s]);

  const strength = useQuery({ queryKey: ['strength', value], queryFn: () => send<number>({ t: 'strength', password: value }), enabled: !!value, gcTime: 0 });
  const { pw, pp } = s;
  const setPw = (p: Partial<PasswordOptions>) => setS({ ...s, pw: { ...pw, ...p } });
  const setPp = (p: Partial<PassphraseOptions>) => setS({ ...s, pp: { ...pp, ...p } });
  const noClass = s.mode === 'password' && !pw.lowercase && !pw.uppercase && !pw.numbers && !pw.special;
  const usable = !!value && !noClass;

  return (
    <div role="group" aria-label="Password generator" className="flex flex-col gap-3">
      <div className="rounded-2xl bg-[#16140F] p-4 text-[#F5F3EE]">
        <output data-testid="generated" className="block min-h-[52px] break-all font-mono text-lg font-semibold">
          {noClass ? <span className="text-sm">Pick at least one character set</span> : <Colored text={value} />}
        </output>
        <div className="mt-3 flex items-center gap-2">
          <span className="flex-1 [&_b]:!text-[#B9B4A7]">{usable && strength.data !== undefined && <StrengthMeter value={meterValue(strength.data)} />}</span>
          <button type="button" aria-label="Regenerate" onClick={() => void run()} className="inline-flex size-8 items-center justify-center rounded-sm bg-[#2E2B23]"><RefreshCw className="size-3.5" /></button>
          <button type="button" disabled={!usable} onClick={() => (onUse ? onUse(value) : void copy(value, 'Password'))}
            className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-brand px-3 text-[12.5px] font-semibold text-[#16140F] disabled:opacity-50">
            {onUse ? <><Check className="size-3.5" />Use</> : <><Copy className="size-3.5" />Copy</>}
          </button>
        </div>
      </div>
      {err && <p role="alert" className="text-xs text-destructive-text">{err}</p>}
      <div className="flex rounded-lg bg-secondary p-[3px]">
        {(['password', 'passphrase'] as const).map((m) => (
          <button key={m} type="button" aria-pressed={s.mode === m} onClick={() => setS({ ...s, mode: m })}
            className={cn('h-[30px] flex-1 rounded-sm text-[12.5px] font-semibold capitalize', s.mode === m ? 'bg-card shadow-sm' : 'text-muted-foreground')}>{m}</button>
        ))}
      </div>
      {s.mode === 'password' ? (
        <>
          <Slider label="Length" value={pw.length} min={8} max={64} onChange={(length) => setPw({ length })} />
          <div className="divide-y divide-border/60 rounded-xl border border-border bg-card">
            <Toggle label="Uppercase" sample="A–Z" checked={pw.uppercase} onChange={(v) => setPw({ uppercase: v })} />
            <Toggle label="Lowercase" sample="a–z" checked={pw.lowercase} onChange={(v) => setPw({ lowercase: v })} />
            <Toggle label="Numbers" sample="0–9" checked={pw.numbers} onChange={(v) => setPw({ numbers: v })} />
            <Toggle label="Symbols" sample="!@#$" checked={pw.special} onChange={(v) => setPw({ special: v })} />
            <Toggle label="Avoid look-alikes" sample="0O l1" checked={pw.avoidAmbiguous} onChange={(v) => setPw({ avoidAmbiguous: v })} />
          </div>
        </>
      ) : (
        <>
          <Slider label="Words" value={pp.numWords} min={3} max={10} onChange={(numWords) => setPp({ numWords })} />
          <div className="divide-y divide-border/60 rounded-xl border border-border bg-card">
            <label className="flex h-[52px] items-center justify-between px-3.5 text-[13px]">Separator
              <Input value={pp.wordSeparator} maxLength={1} onChange={(e) => setPp({ wordSeparator: e.target.value })} className="h-8 w-12 px-0 text-center" aria-label="Separator" /></label>
            <Toggle label="Capitalize" checked={pp.capitalize} onChange={(v) => setPp({ capitalize: v })} />
            <Toggle label="Include a number" checked={pp.includeNumber} onChange={(v) => setPp({ includeNumber: v })} />
          </div>
        </>
      )}
    </div>
  );
}
