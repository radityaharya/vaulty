import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { send, type TotpInfo } from '@/lib/messages';
import { CopyButton } from './CopyButton';

function Ring({ left, period }: { left: number; period: number }) {
  const r = 8, c = 2 * Math.PI * r;
  const frac = Math.max(0, Math.min(1, left / period));
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" role="img" aria-label={`${Math.ceil(left)} seconds left`} data-testid="totp-ring">
      <circle cx="11" cy="11" r={r} fill="none" strokeWidth="2.5" className="stroke-muted" />
      <circle cx="11" cy="11" r={r} fill="none" strokeWidth="2.5" strokeLinecap="round" transform="rotate(-90 11 11)"
        strokeDasharray={c} strokeDashoffset={c * (1 - frac)} className={left <= 5 ? 'stroke-destructive' : 'stroke-primary'} />
    </svg>
  );
}

/** Code is generated in the background (SDK); this view only renders it and refetches at rollover. */
export function TotpField({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ['totp', id],
    queryFn: () => send<TotpInfo>({ t: 'totp', id }),
    staleTime: 0,
    gcTime: 0,
  });
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const info = q.data;
  useEffect(() => {
    if (info && now >= info.expiresAt && !q.isFetching) void q.refetch();
  }, [now, info, q]);

  if (q.isError) return <div className="px-3 py-2 text-xs text-destructive">{q.error.message}</div>;
  if (!info) return <div className="px-3 py-2"><div className="bg-muted h-9 w-40 animate-pulse rounded-md" /></div>;
  const left = Math.max(0, (info.expiresAt - now) / 1000);
  const shown = info.steam ? info.code : `${info.code.slice(0, 3)} ${info.code.slice(3)}`;
  return (
    <div className="group/field hover:bg-muted/60 flex items-center gap-2 rounded-lg px-3 py-2 transition-colors">
      <div className="min-w-0 flex-1">
        <div className="text-muted-foreground mb-0.5 text-[11px] font-medium">One-time password{info.steam ? ' (Steam)' : ''}</div>
        <div data-testid="totp-code" className="font-mono text-lg font-medium tracking-[0.12em] tabular-nums">{shown}</div>
      </div>
      <Ring left={left} period={info.period} />
      <CopyButton value={info.code} label="one-time password" />
    </div>
  );
}
