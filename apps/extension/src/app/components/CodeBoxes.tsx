import { useRef } from 'react';
import { cn } from '@vaulty/ui/lib/utils';

const LEN = 6;

/** Six single-digit boxes. Typing advances, Backspace steps back, and a pasted code fills all of them. */
export function CodeBoxes({ value, onChange, invalid }: { value: string; onChange: (v: string) => void; invalid?: boolean }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const focus = (i: number) => refs.current[Math.max(0, Math.min(LEN - 1, i))]?.focus();

  function put(i: number, raw: string) {
    const digits = raw.replace(/\D/g, '');
    if (!digits) return;
    const next = value.padEnd(LEN, ' ').split('');
    let j = i;
    for (const d of digits) { if (j < LEN) next[j++] = d; }
    onChange(next.join('').replace(/ +$/, '').replace(/ /g, ''));
    focus(j);
  }

  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="sr-only">Verification code</legend>
      <div className="flex items-center gap-1.5">
        {Array.from({ length: LEN }, (_, i) => (
          <span key={i} className="contents">
            {i === 3 && <span aria-hidden className="mx-0.5 h-0.5 w-2.5 rounded-full bg-input" />}
            <input
              id={i === 0 ? 'code' : undefined}
              ref={(el) => { refs.current[i] = el; }}
              aria-label={`Digit ${i + 1}`}
              aria-invalid={invalid || undefined}
              autoFocus={i === 0}
              autoComplete={i === 0 ? 'one-time-code' : 'off'}
              inputMode="numeric"
              value={value[i] ?? ''}
              onChange={(e) => put(i, e.target.value)}
              onFocus={(e) => e.target.select()}
              onPaste={(e) => { e.preventDefault(); put(0, e.clipboardData.getData('text')); }}
              onKeyDown={(e) => {
                if (e.key === 'Backspace' && !value[i]) { e.preventDefault(); onChange(value.slice(0, Math.max(0, i - 1))); focus(i - 1); }
                else if (e.key === 'Backspace') { onChange(value.slice(0, i)); }
                else if (e.key === 'ArrowLeft') focus(i - 1);
                else if (e.key === 'ArrowRight') focus(i + 1);
              }}
              className={cn(
                'field-focus h-14 w-[46px] rounded-lg border bg-card text-center font-mono text-[22px] font-semibold outline-none transition-[border-color,box-shadow] duration-120 focus:border-foreground focus:shadow-[0_0_0_3px_var(--ring-halo)]',
                invalid ? 'border-destructive-text' : 'border-input'
              )}
            />
          </span>
        ))}
      </div>
    </fieldset>
  );
}
