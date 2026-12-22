// Tiny stand-ins for the third-party services Vaultwarden talks to, so its real 2FA code paths run in tests.
import { createHmac } from 'node:crypto';

/** Yubico OTP validation API v2.0. Signs responses like YubiCloud does; rejects a replayed OTP. */
export function startYubico(secretB64: string, port = 9300) {
  const key = Buffer.from(secretB64, 'base64');
  const seen = new Set<string>();
  const sign = (p: Record<string, string>) =>
    createHmac('sha1', key).update(Object.keys(p).sort().map((k) => `${k}=${p[k]}`).join('&')).digest('base64');
  const server = Bun.serve({
    port,
    // Vaultwarden only accepts an https Yubico server; the container trusts this self-signed cert via SSL_CERT_FILE.
    tls: { key: Bun.file(`${process.env.VAULTY_TMP ?? '/tmp/vaulty'}/tls/key.pem`), cert: Bun.file(`${process.env.VAULTY_TMP ?? '/tmp/vaulty'}/tls/cert.pem`) },
    fetch(req) {
      const q = Object.fromEntries(new URL(req.url).searchParams) as Record<string, string>;
      const { h, ...rest } = q;
      let status = 'OK';
      if (!q.otp || !q.nonce) status = 'MISSING_PARAMETER';
      else if (h !== sign(rest)) status = 'BAD_SIGNATURE';
      else if (q.otp.length !== 44 || !/^[cbdefghijklnrtuv]+$/.test(q.otp)) status = 'BAD_OTP';
      else if (seen.has(q.otp)) status = 'REPLAYED_OTP';
      if (status === 'OK') seen.add(q.otp);
      const body: Record<string, string> = { otp: q.otp ?? '', nonce: q.nonce ?? '', t: new Date().toISOString().replace(/\.\d+Z$/, 'Z0000'), status, sl: '100' };
      const lines = Object.entries({ ...body, h: sign(body) }).map(([k, v]) => `${k}=${v}`).join('\r\n');
      return new Response(lines + '\r\n\r\n');
    },
  });
  return { stop: () => server.stop(true), seen };
}

/** A valid-looking modhex YubiKey OTP: 12-char public id + 32 chars that differ per touch. */
export function yubiOtp(publicId: string, n: number) {
  const M = 'cbdefghijklnrtuv';
  let s = '';
  for (let i = 0; i < 32; i++) s += M[(n * 7 + i * 5 + (n >> 2)) % 16];
  return publicId + s;
}

/** Minimal SMTP sink. Resolves mail bodies so a test can read the 2FA code Vaultwarden "emailed". */
export function startSmtp(port = 2525) {
  const mails: { to: string; body: string }[] = [];
  const server = Bun.listen<{ buf: string; data: boolean; to: string; body: string }>({
    hostname: '127.0.0.1',
    port,
    socket: {
      open(s) { s.data = { buf: '', data: false, to: '', body: '' }; s.write('220 mock ESMTP\r\n'); },
      data(s, chunk) {
        const st = s.data;
        st.buf += chunk.toString();
        for (;;) {
          if (st.data) {
            const end = st.buf.indexOf('\r\n.\r\n');
            if (end < 0) return;
            st.body = st.buf.slice(0, end);
            st.buf = st.buf.slice(end + 5);
            st.data = false;
            mails.push({ to: st.to, body: st.body });
            s.write('250 queued\r\n');
            continue;
          }
          const nl = st.buf.indexOf('\r\n');
          if (nl < 0) return;
          const line = st.buf.slice(0, nl);
          st.buf = st.buf.slice(nl + 2);
          const cmd = line.slice(0, 4).toUpperCase();
          if (cmd === 'EHLO' || cmd === 'HELO') s.write('250-mock\r\n250 8BITMIME\r\n');
          else if (cmd === 'MAIL') s.write('250 ok\r\n');
          else if (cmd === 'RCPT') { st.to = line.replace(/.*<([^>]*)>.*/, '$1'); s.write('250 ok\r\n'); }
          else if (cmd === 'DATA') { st.data = true; s.write('354 go\r\n'); }
          else if (cmd === 'RSET' || cmd === 'NOOP') s.write('250 ok\r\n');
          else if (cmd === 'QUIT') { s.write('221 bye\r\n'); s.end(); }
          else s.write('250 ok\r\n');
        }
      },
    },
  });
  /** The latest 6-digit code mailed to `to`, decoding quoted-printable. Matches the sentence, as a Message-ID can hold six digits too. */
  const lastCode = (to: string) => {
    for (let i = mails.length - 1; i >= 0; i--) {
      const m = mails[i]!;
      if (!m.to.toLowerCase().includes(to.toLowerCase())) continue;
      const text = m.body.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_x, h) => String.fromCharCode(parseInt(h, 16)));
      const hit = text.match(/verification code is:\s*(\d{6})\b/i);
      if (hit) return hit[1]!;
    }
    return null;
  };
  return { mails, lastCode, stop: () => server.stop(true) };
}
