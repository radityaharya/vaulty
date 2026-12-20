import { useState, type ComponentProps, type ReactNode } from 'react';
import { Eye, EyeOff, Settings } from 'lucide-react';
import { cn } from '@vaulty/ui/lib/utils';

/** Ink tile with the lime keyhole, the one logo mark used on every surface. */
export function Keyhole({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="currentColor" className={className} style={style}>
      <circle cx="12" cy="9.75" r="4.5" /><rect x="10.5" y="12.75" width="3" height="6.75" rx="1.5" />
    </svg>
  );
}

export function Brand({ size = 30, className }: { size?: number; className?: string }) {
  return (
    <span aria-hidden className={cn('flex shrink-0 items-center justify-center rounded-[9px] bg-tile text-brand', className)} style={{ width: size, height: size }}>
      <Keyhole style={{ width: size * 0.6, height: size * 0.6 }} />
    </span>
  );
}

export const openSettings = () => void chrome.runtime.openOptionsPage();

/** Label, field and error, wired together so screen readers announce the problem. */
export function FormField({ id, label, aside, error, children }: { id: string; label: string; aside?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between">
        <label htmlFor={id} className="text-xs font-semibold">{label}</label>
        {aside}
      </div>
      {children}
      {error && <p id={`${id}-error`} role="alert" className="mt-1.5 text-xs text-destructive-text">{error}</p>}
    </div>
  );
}

/** Bordered field with a trailing slot. The border and lime halo follow focus anywhere inside. */
export function FieldShell({ className, children, invalid }: { className?: string; children: ReactNode; invalid?: boolean }) {
  return (
    <div className={cn('field-focus flex h-10 items-center gap-2 rounded-lg border bg-card pl-3 pr-1.5 transition-[border-color,box-shadow] duration-120', invalid ? 'border-destructive-text' : 'border-input', className)}>
      {children}
    </div>
  );
}

const bare = 'h-full min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-muted-foreground';

export function PasswordInput({ className, ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  const [shown, setShown] = useState(false);
  return (
    <FieldShell invalid={props['aria-invalid'] === true || props['aria-invalid'] === 'true'}>
      <input {...props} type={shown ? 'text' : 'password'} spellCheck={false} className={cn(bare, className)} />
      <button type="button" aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown} onClick={() => setShown(!shown)}
        className="inline-flex size-8 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground">
        {shown ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
      </button>
    </FieldShell>
  );
}

export function TextInput({ className, ...props }: ComponentProps<'input'>) {
  return (
    <FieldShell className="pr-3" invalid={props['aria-invalid'] === true || props['aria-invalid'] === 'true'}>
      <input {...props} className={cn(bare, className)} />
    </FieldShell>
  );
}

/** Frame for logged-out and locked screens. Popup, side panel and approval window all show the same column. */
export function AuthFrame({ children }: { children: ReactNode }) {
  return <div className="animate-in-fast relative mx-auto flex h-full min-h-[600px] w-full max-w-[420px] flex-col">{children}</div>;
}

export function AuthHeader({ right }: { right?: ReactNode }) {
  return (
    <header className="flex items-center gap-[9px] pl-4 pr-3.5 pt-3.5">
      <Brand />
      <span className="font-display text-[17px] font-bold">Vaulty</span>
      <span className="flex-1" />
      {right ?? (
        <button type="button" aria-label="Settings" onClick={openSettings} className="inline-flex size-8 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground">
          <Settings className="size-4" />
        </button>
      )}
    </header>
  );
}
