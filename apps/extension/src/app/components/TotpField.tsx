import { useCopy } from '../lib/use-settings';
import { useTotp } from './use-totp';
import { FieldRow } from './vaulty/field-group';
import { OtpCode, OtpRing } from './vaulty/otp';

export function TotpField({ id }: { id: string }) {
  const copy = useCopy();
  const { info, error, remaining } = useTotp(id);
  if (error) return <FieldRow label="One-time code" value={<span role="alert" className="text-destructive-text">{error.message}</span>} />;
  if (!info) return <FieldRow label="One-time code" value={<span className="inline-block h-6 w-28 animate-pulse rounded-md bg-muted" />} />;
  return (
    <FieldRow
      label={info.steam ? 'One-time code (Steam)' : 'One-time code'}
      value={
        <span className="flex items-baseline gap-2">
          <span data-testid="totp-code" className="text-xl">{info.steam ? <span className="font-mono font-semibold tracking-[0.1em]">{info.code}</span> : <OtpCode code={info.code} />}</span>
          <span className="text-xs text-muted-foreground">{remaining}s</span>
        </span>
      }
      trailing={<span data-testid="totp-ring" aria-label={`${remaining} seconds left`} role="img" className="mr-1"><OtpRing remaining={remaining} period={info.period} /></span>}
      onCopy={() => copy(info.code, 'Code')}
    />
  );
}
