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

console.log(`${fail ? 'FAILED' : 'ALL PASSED'} ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
