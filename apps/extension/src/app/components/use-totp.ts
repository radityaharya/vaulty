import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { send, type TotpInfo } from '@/lib/messages';

/** The code comes from the background (SDK); this only refetches at rollover and counts down. */
export function useTotp(id: string | null) {
  const q = useQuery({
    queryKey: ['totp', id],
    queryFn: () => send<TotpInfo>({ t: 'totp', id: id! }),
    enabled: !!id,
    staleTime: 0,
    gcTime: 0,
  });
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!id) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [id]);
  const info = q.data;
  useEffect(() => {
    if (info && now >= info.expiresAt && !q.isFetching) void q.refetch();
  }, [now, info, q]);
  return { info, error: q.error, remaining: info ? Math.max(0, Math.ceil((info.expiresAt - now) / 1000)) : 0 };
}
