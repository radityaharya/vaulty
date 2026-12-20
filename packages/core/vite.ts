import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const WASM_FILES = ['bitwarden_wasm_internal_bg.wasm', 'bitwarden_wasm_internal_bg.mvp.wasm'];

/** Copies the SDK wasm into `<publicDir>/sdk/` so the app serves it as a real file (see src/sdk/wasm.ts). */
export function copySdkWasm(publicDir: string): void {
  const pkgDir = dirname(createRequire(import.meta.url).resolve('@bitwarden/sdk-internal/package.json'));
  const out = join(publicDir, 'sdk');
  mkdirSync(out, { recursive: true });
  for (const f of WASM_FILES) copyFileSync(join(pkgDir, f), join(out, f));
}
