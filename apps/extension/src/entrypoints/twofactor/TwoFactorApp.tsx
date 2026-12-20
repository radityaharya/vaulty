import { useEffect, useRef, useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { send } from '@/lib/messages';
import { useTheme } from '@/app/lib/theme';
import { useQuery } from '@tanstack/react-query';
import { settingsQ } from '@/app/lib/queries';
import { Brand } from '@/app/components/AuthShell';
import { Button } from '@vaulty/ui/primitives/button';

interface Req { id: string; data: unknown; serverUrl: string }

const b64 = (s: string) => btoa(encodeURIComponent(s).replace(/%([0-9A-F]{2})/g, (_m, h) => String.fromCharCode(parseInt(h, 16))));

/** Hosts the server's own WebAuthn connector page in an iframe (as the official clients do) and relays its one-shot result. */
export function TwoFactorApp() {
  const [req, setReq] = useState<Req | null>(null);
  const [error, setError] = useState('');
  const frame = useRef<HTMLIFrameElement>(null);
  const settings = useQuery(settingsQ);
  useTheme(settings.data?.theme ?? 'system');

  useEffect(() => { send<Req>({ t: 'tfWebauthnRequest' }).then(setReq, (e) => setError(e instanceof Error ? e.message : String(e))); }, []);

  useEffect(() => {
    if (!req) return;
    const origin = new URL(req.serverUrl).origin;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== frame.current?.contentWindow || typeof e.data !== 'string') return;
      const i = e.data.indexOf('|');
      const kind = e.data.slice(0, i), body = e.data.slice(i + 1);
      if (kind === 'success') void send({ t: 'tfWebauthnResult', id: req.id, token: body, error: null });
      else if (kind === 'error') setError(body);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [req]);

  const src = req && `${req.serverUrl.replace(/\/+$/, '')}/webauthn-connector.html?` + new URLSearchParams({
    data: b64(JSON.stringify(req.data)),
    parent: encodeURIComponent(location.href),
    btnText: encodeURIComponent('Use your security key'),
    btnAwaitingInteractionText: encodeURIComponent('Waiting for your security key…'),
    v: '1',
  });

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <Brand size={44} />
      <div>
        <h1 className="font-display text-[22px] font-bold leading-tight">Use your security key</h1>
        <p className="text-muted-foreground mt-1 text-xs">Insert or tap your key when your browser asks.</p>
      </div>
      {src ? (
        <iframe ref={frame} title="Security key" src={src} allow={`publickey-credentials-get ${new URL(req!.serverUrl).origin}`} className="h-16 w-64 border-0" />
      ) : !error && <Loader2 className="text-muted-foreground animate-spin" />}
      {error && <p role="alert" className="text-destructive-text max-w-xs text-xs">{error}</p>}
      <Button variant="ghost" size="sm" onClick={() => void send({ t: 'tfWebauthnResult', id: req?.id ?? '', token: null, error: 'Cancelled' }).finally(() => window.close())}>
        <KeyRound />Cancel
      </Button>
    </main>
  );
}
