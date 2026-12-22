// Runs the browser suites one after another against the local test servers, the same way in CI and on a laptop.
// Usage: bun scripts/run-e2e.ts [--only name,name] [--skip name,name]
// Vaultwarden refuses a TOTP code it has already accepted, so each suite starts in a fresh 30 s window.
import { spawnSync } from 'node:child_process';

const SUITES = ['e2e-session', 'e2e-v2', 'e2e-popup', 'e2e-vault', 'e2e-flow', 'e2e-autofill', 'e2e-hostile', 'e2e-icons', 'e2e-page-prompts', 'e2e-passkeys', 'e2e-passkeys-synced', 'e2e-options', 'e2e-attachments'];
const TWO_FACTOR = 'e2e-twofactor';

const flag = (name: string) => (process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? '').split(',').filter(Boolean);
const only = flag('only');
const skip = flag('skip');
const cwd = new URL('../apps/extension/', import.meta.url).pathname;
const script = (n: string) => new URL(`./${n}.ts`, import.meta.url).pathname;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const run = (cmd: string, args: string[]) => {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (r.status !== 0) console.log(`FAILED ${args.join(' ')}: exit ${r.status}, signal ${r.signal}${r.error ? `, ${r.error.message}` : ''}`);
  return r.status === 0;
};

async function nextWindow() {
  const left = 30000 - (Date.now() % 30000);
  await sleep(left + 1000);
}

const results: [string, boolean][] = [];
const wanted = (n: string) => (!only.length || only.includes(n)) && !skip.includes(n);

for (const name of SUITES.filter(wanted)) {
  console.log(`\n=== ${name}`);
  await nextWindow();
  results.push([name, run('bun', [script(name)])]);
  run('bun', [script('cleanup-e2e')]);
}

// The recovery-code step wipes 2FA on the second server, so it runs last on a fresh one.
if (wanted(TWO_FACTOR)) {
  console.log(`\n=== ${TWO_FACTOR}`);
  const reset = spawnSync('bash', [new URL('./tf-reset.sh', import.meta.url).pathname], { cwd, stdio: 'inherit' }).status === 0;
  results.push([TWO_FACTOR, reset && run('bun', [script(TWO_FACTOR)])]);
}

console.log('\n' + results.map(([n, ok]) => `${ok ? 'PASS' : 'FAIL'}  ${n}`).join('\n'));
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
