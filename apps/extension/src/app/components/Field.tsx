import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Button } from '@vaulty/ui/primitives/button';
import { cn } from '@vaulty/ui/lib/utils';
import { CopyButton } from './CopyButton';

export function Field({ label, value, secret, mono, multiline, href }: {
  label: string; value: string; secret?: boolean; mono?: boolean; multiline?: boolean; href?: boolean;
}) {
  const [show, setShow] = useState(false);
  if (!value) return null;
  const hidden = secret && !show;
  return (
    <div className="group/field hover:bg-muted/60 flex items-start gap-1 rounded-lg px-3 py-2 transition-colors">
      <div className="min-w-0 flex-1">
        <div className="text-muted-foreground mb-0.5 text-[11px] font-medium">{label}</div>
        <div className={cn('text-[13px] break-words', mono && 'font-mono', multiline && 'whitespace-pre-wrap', hidden && 'tracking-[0.2em]')}>
          {hidden ? '••••••••••••' : href ? <a className="text-primary hover:underline" href={value} target="_blank" rel="noreferrer noopener">{value}</a> : value}
        </div>
      </div>
      <div className="flex shrink-0 items-center opacity-0 transition-opacity group-focus-within/field:opacity-100 group-hover/field:opacity-100">
        {secret && (
          <Button type="button" variant="ghost" size="icon-sm" aria-label={show ? `Hide ${label}` : `Show ${label}`} onClick={() => setShow((s) => !s)}>
            {show ? <EyeOff /> : <Eye />}
          </Button>
        )}
        <CopyButton value={value} label={label} />
      </div>
    </div>
  );
}
