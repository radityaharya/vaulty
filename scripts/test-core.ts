// Unit-level checks for SDK-backed TOTP and generators, run in node against the real wasm.
import { loadSdk, configureSdk } from '@vaulty/core/sdk/wasm';
import { generateTotp } from '@vaulty/core/totp';
import { generatePassword, generatePassphrase, DEFAULT_PASSWORD, DEFAULT_PASSPHRASE } from '@vaulty/core/generator';
import { totp } from './lib';

configureSdk({ baseUrl: 'file://' + new URL('../apps/extension/public', import.meta.url).pathname });
await loadSdk();
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, x?: unknown) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`, c ? '' : JSON.stringify(x ?? '')); };

const secrets = ['JBSWY3DPEHPK3PXP', 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 'NB2W45DFOIZA'];
let mismatches = 0, n = 0;
for (const s of secrets) for (let i = 0; i < 200; i++) {
  const t = 1_700_000_000_000 + i * 7_919_000; // spread over many windows
  n++; if (generateTotp(s, t).code !== totp(s, t)) mismatches++;
}
ok(mismatches === 0, `SDK TOTP == independent RFC 6238 generator (${n} samples)`, mismatches);
ok(generateTotp(`otpauth://totp/x:y?secret=${secrets[0]}&issuer=x`, 59000).code === totp(secrets[0]!, 59000), 'otpauth:// URI accepted');
const steam = generateTotp('steam://JBSWY3DPEHPK3PXP', 59000).code;
ok(/^[23456789BCDFGHJKMNPQRTVWXY]{5}$/.test(steam), 'Steam code is 5 chars of the Steam alphabet', steam);

// Independent Steam Guard: HMAC-SHA1 over the 30 s counter, dynamic truncation, then 5 base-26-ish digits of the Steam alphabet.
import { createHmac } from 'node:crypto';
function steamRef(b32: string, t: number) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
  for (const c of b32) bits += A.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(Array.from({ length: bits.length >> 3 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2)));
  const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
  const h = createHmac('sha1', key).update(ctr).digest(); const o = h[h.length - 1]! & 15;
  let v = h.readUInt32BE(o) & 0x7fffffff; const S = '23456789BCDFGHJKMNPQRTVWXY'; let out = '';
  for (let i = 0; i < 5; i++) { out += S[v % S.length]; v = Math.floor(v / S.length); }
  return out;
}
let sm = 0;
for (const s of secrets) for (let i = 0; i < 100; i++) { const t = 1_700_000_000_000 + i * 7_919_000; if (generateTotp(`steam://${s}`, t).code !== steamRef(s, t)) sm++; }
ok(sm === 0, 'Steam code == independent Steam Guard implementation (300 samples)', sm);

for (const len of [8, 20, 64, 128]) ok(generatePassword({ ...DEFAULT_PASSWORD, length: len }).length === len, `password length ${len}`);
const digitsOnly = generatePassword({ ...DEFAULT_PASSWORD, length: 30, lowercase: false, uppercase: false, special: false });
ok(/^\d{30}$/.test(digitsOnly), 'numbers-only password', digitsOnly);
const noSpecial = Array.from({ length: 50 }, () => generatePassword({ ...DEFAULT_PASSWORD, special: false }));
ok(noSpecial.every((p) => /^[A-Za-z0-9]+$/.test(p)), 'special=false excludes symbols');
const withMins = Array.from({ length: 50 }, () => generatePassword({ ...DEFAULT_PASSWORD, length: 12, minNumber: 3, minSpecial: 3 }));
ok(withMins.every((p) => (p.match(/\d/g)?.length ?? 0) >= 3 && (p.match(/[^A-Za-z0-9]/g)?.length ?? 0) >= 3), 'min numbers/specials honoured');
ok(new Set(Array.from({ length: 100 }, () => generatePassword(DEFAULT_PASSWORD))).size === 100, '100 generated passwords are all distinct');
const pp = generatePassphrase({ numWords: 5, wordSeparator: '.', capitalize: true, includeNumber: true });
ok(pp.split('.').length === 5 && pp.split('.').every((w) => /^[A-Z]/.test(w)) && /\d/.test(pp), 'passphrase options honoured', pp);
ok(generatePassphrase(DEFAULT_PASSPHRASE).split('-').length === 4, 'default passphrase has 4 words');

// ---- Duo redirect parsing (logic only; no Duo tenant was available to run the real prompt)
const { duoTokenFromUrl, validDuoUrl } = await import('../apps/extension/src/background/duo-url');
const SRV = 'https://vault.example.com';
ok(duoTokenFromUrl(`${SRV}/duo-redirect-connector.html?code=abc&state=xyz`, SRV) === 'abc|xyz', 'Duo: token is code|state');
ok(duoTokenFromUrl(`${SRV}/duo-redirect-connector.html?code=abc`, SRV) === null, 'Duo: missing state gives no token');
ok(duoTokenFromUrl('https://evil.example/duo-redirect-connector.html?code=a&state=b', SRV) === null, 'Duo: redirect on another origin is ignored');
ok(duoTokenFromUrl(`${SRV}/other.html?code=a&state=b`, SRV) === null, 'Duo: other pages on the server are ignored');
ok(validDuoUrl('https://api-123.duosecurity.com/oauth/v1/authorize?x=1'), 'Duo: real Duo host accepted');
ok(!validDuoUrl('http://api-123.duosecurity.com/x') && !validDuoUrl('https://duosecurity.com.evil.io/x') && !validDuoUrl('javascript:alert(1)') && !validDuoUrl(42), 'Duo: http, lookalike hosts, js: and non-strings refused');

console.log(`${fail ? 'FAILED' : 'ALL PASSED'} ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
